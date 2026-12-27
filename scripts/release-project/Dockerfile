FROM node:26-bookworm@sha256:46b1474ea201f33d5e7e48161021d9951de265d886ec0e638ebfb430ac3e84be
RUN curl --fail --silent --show-error https://registry.npmjs.org/@pnpm/exe.linux-x64/-/exe.linux-x64-12.30.1.tgz -o /tmp/pnpm.tgz \
    && test "$(openssl dgst -sha512 -binary /tmp/pnpm.tgz | openssl base64 -A)" = 'WMPwIwsKex7d1yHcJt+cbaDV3cgqG26kVf3+0D4lk0UbjdPwi2OpTh2lj7XaeC9yLvcY4ymwwDaK6P+TLrP5aQ==' \
    && tar -xzf /tmp/pnpm.tgz -C /usr/local/bin --strip-components=1 package/pnpm \
    && chmod 755 /usr/local/bin/pnpm && rm /tmp/pnpm.tgz && test "$(pnpm --version)" = '12.30.1'
USER node
WORKDIR /home/node
