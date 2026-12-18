#define _GNU_SOURCE
#include <grp.h>
#include <stdio.h>
#include <sys/types.h>
#include <unistd.h>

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
    execvp(argv[1], &argv[1]);
    perror("run-as-sandbox: exec failed");
    return 127;
}
