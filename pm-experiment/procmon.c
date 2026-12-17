#define _WIN32_WINNT 0x0600
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <psapi.h>
#include <stdio.h>
#include <stdlib.h>
#include <conio.h>

#define MAX_PIDS 8

static unsigned long long ft_u64(FILETIME ft) {
    return ((unsigned long long)ft.dwHighDateTime << 32) | ft.dwLowDateTime;
}

static int sample_cpu(HANDLE *h, int n, unsigned long long *cpu_out) {
    unsigned long long cpu = 0;
    for (int i = 0; i < n; i++) {
        FILETIME ct, et, kt, ut;
        if (!GetProcessTimes(h[i], &ct, &et, &kt, &ut)) return 0;
        cpu += ft_u64(kt) + ft_u64(ut);
    }
    *cpu_out = cpu;
    return 1;
}

static int sample_procs(HANDLE *h, int n, unsigned long long *cpu_out,
                        unsigned long long *priv_out, unsigned long long *ws_out) {
    unsigned long long cpu = 0, priv = 0, ws = 0;
    for (int i = 0; i < n; i++) {
        FILETIME ct, et, kt, ut;
        if (!GetProcessTimes(h[i], &ct, &et, &kt, &ut)) return 0;
        cpu += ft_u64(kt) + ft_u64(ut);

        PROCESS_MEMORY_COUNTERS_EX pmc;
        pmc.cb = sizeof(pmc);
        if (GetProcessMemoryInfo(h[i], (PROCESS_MEMORY_COUNTERS *)&pmc, sizeof(pmc))) {
            priv += pmc.PrivateUsage;
            ws += pmc.WorkingSetSize;
        }
    }
    *cpu_out = cpu;
    *priv_out = priv;
    *ws_out = ws;
    return 1;
}

int main(int argc, char **argv) {
    if (argc < 2 || argc - 1 > MAX_PIDS) {
        fprintf(stderr, "Usage: procmon <pid1> [pid2 ...]\n");
        return 1;
    }

    HANDLE h[MAX_PIDS];
    int n = argc - 1;
    for (int i = 0; i < n; i++) {
        DWORD pid = (DWORD)strtoul(argv[i + 1], NULL, 10);
        h[i] = OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_VM_READ, FALSE, pid);
        if (!h[i]) h[i] = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
        if (!h[i]) {
            fprintf(stderr, "Cannot open PID %lu (err %lu)\n", pid, GetLastError());
            return 1;
        }
    }

    HANDLE hStdin = GetStdHandle(STD_INPUT_HANDLE);
    LARGE_INTEGER freq, t0, t1;
    QueryPerformanceFrequency(&freq);

    unsigned long long cpu0 = 0;
    if (!sample_cpu(h, n, &cpu0)) {
        fprintf(stderr, "Initial sample failed\n");
        return 1;
    }
    QueryPerformanceCounter(&t0);

    printf("Monitoring %d PID(s) | [r] reset avg | [q] quit\n", n);
    printf("CPU%% is relative to 1 logical core (100%% = 1 full core)\n\n");

    unsigned long long samples = 0;
    double sum_cpu = 0.0, sum_priv_mb = 0.0, sum_ws_mb = 0.0;

    for (;;) {
        int reset = 0, quit = 0;
        ULONGLONG deadline = GetTickCount64() + 1000;
        for (;;) {
            ULONGLONG now = GetTickCount64();
            if (now >= deadline) break;
            DWORD wait = WaitForSingleObject(hStdin, (DWORD)(deadline - now));
            if (wait != WAIT_OBJECT_0) break;
            INPUT_RECORD rec;
            DWORD read = 0;
            if (!ReadConsoleInput(hStdin, &rec, 1, &read) || read == 0) {
                Sleep((DWORD)(deadline - now));
                break;
            }
            if (rec.EventType == KEY_EVENT && rec.Event.KeyEvent.bKeyDown) {
                char c = rec.Event.KeyEvent.uChar.AsciiChar;
                if (c == 'q' || c == 'Q') { quit = 1; break; }
                if (c == 'r' || c == 'R') { reset = 1; break; }
            }
        }
        if (quit) break;

        unsigned long long cpu1 = 0, priv1 = 0, ws1 = 0;
        if (!sample_procs(h, n, &cpu1, &priv1, &ws1)) {
            printf("\nTarget process exited.\n");
            break;
        }
        QueryPerformanceCounter(&t1);

        if (reset) {
            samples = 0;
            sum_cpu = sum_priv_mb = sum_ws_mb = 0.0;
            cpu0 = cpu1;
            t0 = t1;
            printf("\n--- Averages reset ---\n");
            continue;
        }

        double dt_wall = (double)(t1.QuadPart - t0.QuadPart) / (double)freq.QuadPart;
        double dt_cpu = (cpu1 >= cpu0) ? (double)(cpu1 - cpu0) * 1e-7 : 0.0;
        double cpu_pct = (dt_wall > 0.0) ? (dt_cpu / dt_wall) * 100.0 : 0.0;
        double priv_mb = (double)priv1 / 1048576.0;
        double ws_mb = (double)ws1 / 1048576.0;

        samples++;
        sum_cpu += cpu_pct;
        sum_priv_mb += priv_mb;
        sum_ws_mb += ws_mb;

        printf("CPU: avg %6.2f%% | Private: avg %7.2f MB | WS: avg %7.2f MB\n",
               sum_cpu / samples,
               sum_priv_mb / samples,
               sum_ws_mb / samples);

        cpu0 = cpu1;
        t0 = t1;
    }

    for (int i = 0; i < n; i++) CloseHandle(h[i]);
    return 0;
}
