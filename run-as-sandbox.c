#define _GNU_SOURCE
#include <errno.h>
#include <grp.h>
#include <linux/audit.h>
#include <linux/filter.h>
#include <linux/seccomp.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <sys/prctl.h>
#include <sys/types.h>
#include <sys/syscall.h>
#include <unistd.h>

#if defined(__x86_64__)
#define SANDBOX_AUDIT_ARCH AUDIT_ARCH_X86_64
#elif defined(__aarch64__)
#define SANDBOX_AUDIT_ARCH AUDIT_ARCH_AARCH64
#else
#error "Unsupported architecture for seccomp sandbox"
#endif

#define APPEND_STMT(code, k) do { \
    filter[n++] = (struct sock_filter){(unsigned short)(code), 0, 0, (uint32_t)(k)}; \
} while (0)
#define APPEND_JUMP(code, k, jt, jf) do { \
    filter[n++] = (struct sock_filter){(unsigned short)(code), (uint8_t)(jt), (uint8_t)(jf), (uint32_t)(k)}; \
} while (0)

static int install_seccomp(void) {
    struct sock_filter filter[128];
    unsigned int n = 0;
    APPEND_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, arch));
    APPEND_JUMP(BPF_JMP | BPF_JEQ | BPF_K, SANDBOX_AUDIT_ARCH, 1, 0);
    APPEND_STMT(BPF_RET | BPF_K, SECCOMP_RET_KILL_PROCESS);
    APPEND_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, nr));
#ifdef __X32_SYSCALL_BIT
    APPEND_JUMP(BPF_JMP | BPF_JSET | BPF_K, __X32_SYSCALL_BIT, 0, 1);
    APPEND_STMT(BPF_RET | BPF_K, SECCOMP_RET_KILL_PROCESS);
#endif
    const int blocked[] = {
#ifdef __NR_socket
        __NR_socket,
#endif
#ifdef __NR_socketpair
        __NR_socketpair,
#endif
#ifdef __NR_socketcall
        __NR_socketcall,
#endif
#ifdef __NR_connect
        __NR_connect,
#endif
#ifdef __NR_bind
        __NR_bind,
#endif
#ifdef __NR_listen
        __NR_listen,
#endif
#ifdef __NR_accept
        __NR_accept,
#endif
#ifdef __NR_accept4
        __NR_accept4,
#endif
#ifdef __NR_sendto
        __NR_sendto,
#endif
#ifdef __NR_recvfrom
        __NR_recvfrom,
#endif
#ifdef __NR_sendmsg
        __NR_sendmsg,
#endif
#ifdef __NR_recvmsg
        __NR_recvmsg,
#endif
#ifdef __NR_ptrace
        __NR_ptrace,
#endif
#ifdef __NR_mount
        __NR_mount,
#endif
#ifdef __NR_umount2
        __NR_umount2,
#endif
#ifdef __NR_pivot_root
        __NR_pivot_root,
#endif
#ifdef __NR_unshare
        __NR_unshare,
#endif
#ifdef __NR_setns
        __NR_setns,
#endif
#ifdef __NR_bpf
        __NR_bpf,
#endif
#ifdef __NR_perf_event_open
        __NR_perf_event_open,
#endif
#ifdef __NR_keyctl
        __NR_keyctl,
#endif
#ifdef __NR_userfaultfd
        __NR_userfaultfd,
#endif
#ifdef __NR_open_by_handle_at
        __NR_open_by_handle_at,
#endif
#ifdef __NR_name_to_handle_at
        __NR_name_to_handle_at,
#endif
#ifdef __NR_process_vm_readv
        __NR_process_vm_readv,
#endif
#ifdef __NR_process_vm_writev
        __NR_process_vm_writev,
#endif
#ifdef __NR_init_module
        __NR_init_module,
#endif
#ifdef __NR_finit_module
        __NR_finit_module,
#endif
#ifdef __NR_delete_module
        __NR_delete_module,
#endif
#ifdef __NR_kexec_load
        __NR_kexec_load,
#endif
#ifdef __NR_reboot
        __NR_reboot,
#endif
#ifdef __NR_iopl
        __NR_iopl,
#endif
#ifdef __NR_ioperm
        __NR_ioperm,
#endif
#ifdef __NR_io_uring_setup
        __NR_io_uring_setup,
#endif
#ifdef __NR_io_uring_enter
        __NR_io_uring_enter,
#endif
#ifdef __NR_io_uring_register
        __NR_io_uring_register,
#endif
    };
    for (unsigned int i = 0; i < sizeof(blocked) / sizeof(blocked[0]); i++) {
        APPEND_JUMP(BPF_JMP | BPF_JEQ | BPF_K, blocked[i], 0, 1);
        APPEND_STMT(BPF_RET | BPF_K, SECCOMP_RET_ERRNO | (EPERM & SECCOMP_RET_DATA));
    }
    APPEND_STMT(BPF_RET | BPF_K, SECCOMP_RET_ALLOW);
    struct sock_fprog prog = {.len = (unsigned short)n, .filter = filter};
    return prctl(PR_SET_SECCOMP, SECCOMP_MODE_FILTER, &prog);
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
    if (install_seccomp() != 0) {
        perror("run-as-sandbox: seccomp filter installation failed");
        return 70;
    }
    execvp(argv[1], &argv[1]);
    perror("run-as-sandbox: exec failed");
    return 127;
}
