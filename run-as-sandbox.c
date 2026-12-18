#define _GNU_SOURCE
#include <errno.h>
#include <grp.h>
#include <seccomp.h>
#include <stdio.h>
#include <sys/prctl.h>
#include <sys/types.h>
#include <unistd.h>

static int deny_syscall(scmp_filter_ctx ctx, int syscall_nr) {
    int rc = seccomp_rule_add(ctx, SCMP_ACT_ERRNO(EPERM), syscall_nr, 0);
    if (rc == -EDOM || rc == -ENOSYS) return 0; // syscall is not present on this architecture/kernel
    if (rc < 0) {
        fprintf(stderr, "run-as-sandbox: cannot install seccomp rule (%d)\n", rc);
        return -1;
    }
    return 0;
}

int main(int argc, char **argv) {
    if (argc < 2) {
        fputs("run-as-sandbox: command required\n", stderr);
        return 64;
    }
    if (setgroups(0, NULL) != 0 || setgid(10002) != 0 || setuid(10002) != 0) {
        perror("run-as-sandbox: privilege drop failed");
        return 70;
    }
    if (getuid() != 10002 || geteuid() != 10002 || getgid() != 10002 || getegid() != 10002) {
        fputs("run-as-sandbox: refusing to run without UID/GID isolation\n", stderr);
        return 70;
    }
    if (prctl(PR_SET_DUMPABLE, 0, 0, 0, 0) != 0 ||
        prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) != 0) {
        perror("run-as-sandbox: cannot enable process restrictions");
        return 70;
    }

    // Fail closed if syscall restrictions cannot be installed.
    scmp_filter_ctx ctx = seccomp_init(SCMP_ACT_ALLOW);
    if (!ctx) {
        fputs("run-as-sandbox: seccomp_init failed\n", stderr);
        return 70;
    }
    const int blocked[] = {
        SCMP_SYS(socket), SCMP_SYS(socketpair), SCMP_SYS(connect),
        SCMP_SYS(bind), SCMP_SYS(listen), SCMP_SYS(accept), SCMP_SYS(accept4),
        SCMP_SYS(sendto), SCMP_SYS(recvfrom), SCMP_SYS(sendmsg), SCMP_SYS(recvmsg),
        SCMP_SYS(ptrace), SCMP_SYS(mount), SCMP_SYS(umount2), SCMP_SYS(pivot_root),
        SCMP_SYS(unshare), SCMP_SYS(setns), SCMP_SYS(bpf), SCMP_SYS(perf_event_open),
        SCMP_SYS(keyctl), SCMP_SYS(userfaultfd), SCMP_SYS(open_by_handle_at),
        SCMP_SYS(name_to_handle_at), SCMP_SYS(process_vm_readv), SCMP_SYS(process_vm_writev),
        SCMP_SYS(init_module), SCMP_SYS(finit_module), SCMP_SYS(delete_module),
        SCMP_SYS(kexec_load), SCMP_SYS(reboot), SCMP_SYS(iopl), SCMP_SYS(ioperm),
        SCMP_SYS(io_uring_setup), SCMP_SYS(io_uring_enter), SCMP_SYS(io_uring_register)
    };
    const unsigned int count = sizeof(blocked) / sizeof(blocked[0]);
    for (unsigned int i = 0; i < count; i++) {
        if (deny_syscall(ctx, blocked[i]) != 0) {
            seccomp_release(ctx);
            return 70;
        }
    }
    if (seccomp_load(ctx) != 0) {
        perror("run-as-sandbox: seccomp_load failed");
        seccomp_release(ctx);
        return 70;
    }
    seccomp_release(ctx);
    execvp(argv[1], &argv[1]);
    perror("run-as-sandbox: exec failed");
    return 127;
}
