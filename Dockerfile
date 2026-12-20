FROM node:20-bookworm-slim

# Python + common document-generation libraries.
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-pip ca-certificates git gcc libc6-dev fonts-noto-core \
 && rm -rf /var/lib/apt/lists/* \
 && pip3 install --no-cache-dir --break-system-packages \
      openpyxl python-docx python-pptx pandas pillow requests beautifulsoup4 reportlab matplotlib pypdf pypdfium2 arabic-reshaper python-bidi

# The API process and untrusted code run under different, unprivileged UIDs.
RUN useradd -m -u 10001 runner \
 && useradd -M -u 10002 -s /usr/sbin/nologin sandbox \
 && mkdir -p /app \
 && chown -R runner:runner /app \
 && chmod 755 /app
WORKDIR /app
COPY --chown=runner:runner server.js run-store.js extract.py render_page.py planner_pdf.py run-as-sandbox.c ./
COPY --chown=runner:runner tests/sandbox-smoke.js /tmp/sandbox-smoke.js
RUN gcc -O2 -Wall -Wextra -o /usr/local/bin/run-as-sandbox /app/run-as-sandbox.c \
 && chown root:root /usr/local/bin/run-as-sandbox \
 && chmod 4755 /usr/local/bin/run-as-sandbox \
 && rm /app/run-as-sandbox.c \
 && chmod 640 /app/server.js \
 && chmod 644 /app/extract.py /app/render_page.py
USER runner
RUN node -e 'const cp=require("node:child_process"); const r=cp.spawnSync("/usr/local/bin/run-as-sandbox",["id","-u"],{encoding:"utf8"}); if(r.status!==0||r.stdout.trim()!=="10002") throw new Error("sandbox UID test failed: "+r.stderr); const n=cp.spawnSync("/usr/local/bin/run-as-sandbox",["python3","-c","import socket; socket.socket()"],{encoding:"utf8"}); if(n.status===0) throw new Error("sandbox network syscall unexpectedly allowed");' \
 && node /tmp/sandbox-smoke.js

ENV NODE_ENV=production
EXPOSE 10000
CMD ["node", "server.js"]
