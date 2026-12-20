# Executor security boundary

## Request/API controls

- All non-health endpoints require `Authorization: Bearer EXEC_TOKEN`.
- `EXEC_TOKEN` must be at least 16 characters at startup and is compared using a SHA-256 digest and Node's constant-time comparison.
- `POST /run` requires JSON and rejects non-object payloads.
- Request bodies are streamed with a hard 300,000-byte cap. Oversized bodies are drained without buffering and return HTTP 413.
- The public health endpoint returns only `{ "ok": true }`; runtime version details are not exposed.
- HTTP request/header/keep-alive timeouts and header-count limits are configured.

## Execution isolation

- User code and document parsers run as UID/GID 10002 via `run-as-sandbox`.
- The launcher installs a seccomp filter that blocks socket creation and network-related syscalls, plus ptrace, mount, namespace, BPF, and other privileged operations.
- User code and parser processes receive constrained environments without `EXEC_TOKEN`.
- CPU time, virtual memory, process count, open file descriptors, output size, and generated file size are bounded.
- Parser subprocesses run in a separate process group and are killed on timeout.
- Document directories are searchable but not listable by the sandbox UID. Each directory name is a random 128-bit identifier; uploaded files are readable by the sandbox parser but remain inaccessible through directory listing.

## Remaining limitation

All jobs still run inside one shared Docker container. This is not a disposable container or a separate filesystem namespace per execution. The controls are defense-in-depth, not a guarantee against every kernel/container escape. Keep the Executor owner-only, retain explicit code approval, and do not expose it as a public multi-tenant code runner.

## Deployment requirement

Changes to `server.js`, `run-as-sandbox.c`, or `Dockerfile` require a fresh Docker image build and Railway redeployment. A GitHub source change alone does not update the running Railway service.

## Validation

```sh
node --check server.js
gcc -O2 -Wall -Wextra -Werror -fsyntax-only run-as-sandbox.c
node --test tests/executor-security.test.mjs
```

The Docker build also performs a smoke test that verifies the launcher drops to UID 10002 and that Python socket creation is denied by seccomp.

## Output retention hardening

Completed runs retain separate bounded output directories (up to eight runs, ten minutes each). Starting a new run does not delete the earlier run's files. The output directory is sealed to the runner UID after execution, and downloads require the original registered regular file, with no symlink/hardlink following and bounded size. This improves confidentiality and availability between jobs, but does not turn the shared container into a fully disposable filesystem sandbox. The Docker image must be rebuilt and the external host redeployed for these changes to take effect.
