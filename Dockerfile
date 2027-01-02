# syntax=docker/dockerfile:1

# MultiRover Production Application Image
# Purpose: Builds the web application, Node dependencies, native hardware
# workers, and pinned runtime tools into one amd64 server image.
# Scope: Packages the application and its private controller command in one
# image. Compose still isolates their processes, mounts, and privileges.
# Build with `docker buildx bake`, which joins this file with the TTS Dockerfile.

ARG FEDORA_VERSION=43
# Fedora republishes its version tags regularly, and a fresh CI builder always
# resolves the newest one. Pinning the digest keeps an upstream refresh from
# silently rebuilding the whole runtime stage, including every TTS install.
# Update it deliberately with `docker buildx imagetools inspect fedora:43`.
ARG FEDORA_DIGEST=sha256:f01112b9a1f1d0504ad962d9adfa401425033f8ab067e0a821904ebdde5b8ca5

FROM fedora:${FEDORA_VERSION}@${FEDORA_DIGEST} AS architecture-check
ARG FEDORA_VERSION
ARG TARGETARCH
# The central server is currently deployed and verified only on amd64. Failing
# here avoids publishing an ARM image whose native workers and hardware paths
# have never been exercised on a real ARM server.
RUN test "${TARGETARCH}" = "amd64" || (echo "MultiRover server images support only linux/amd64." >&2; exit 1)

# Both Node builders reuse the same installed toolchain layer.
# Fedora 43 uses DNF5. Cache metadata and RPMs outside image layers, and keep
# downloads after installation so invalidated layers can reuse them.
FROM architecture-check AS node-build-base
RUN --mount=type=cache,id=dnf-${FEDORA_VERSION}-node-build-base,target=/var/cache/libdnf5,sharing=locked \
    dnf install -y --setopt=install_weak_deps=False --setopt=keepcache=True nodejs npm

FROM node-build-base AS webui-build
WORKDIR /build
# Copy dependency manifests first so ordinary source edits retain the expensive
# npm cache layer. npm ci makes the checked-in lockfile the exact dependency
# source rather than resolving a new tree during image publication.
COPY webui/package.json webui/package-lock.json ./webui/
RUN --mount=type=cache,target=/root/.npm \
    cd webui && npm ci
# Keep the pinned browser publisher in a reusable layer across UI source edits.
COPY webui/scripts/prepareMediaMtx.js ./webui/scripts/prepareMediaMtx.js
RUN cd webui && node scripts/prepareMediaMtx.js
COPY webui ./webui
# Vite deliberately emits into ../server/public. Create that destination in the
# isolated builder and copy only its finished files into the runtime stage.
RUN mkdir -p server/public && cd webui && npm run build

FROM node-build-base AS server-dependencies
RUN --mount=type=cache,id=dnf-${FEDORA_VERSION}-server-dependencies,target=/var/cache/libdnf5,sharing=locked \
    dnf install -y --setopt=install_weak_deps=False --setopt=keepcache=True gcc-c++ make python3
WORKDIR /build/server
COPY server/package.json server/package-lock.json ./
# Native Node modules compile here when a matching prebuild is unavailable;
# neither the compiler nor npm's download cache is copied into the final image.
RUN --mount=type=cache,target=/root/.npm \
    npm ci --omit=dev

FROM architecture-check AS native-workers
RUN --mount=type=cache,id=dnf-${FEDORA_VERSION}-native-workers,target=/var/cache/libdnf5,sharing=locked \
    dnf install -y --setopt=install_weak_deps=False --setopt=keepcache=True \
      bluez-libs-devel \
      gcc-c++ \
      libcap \
      make \
      pkgconf-pkg-config \
      wiiuse-devel
WORKDIR /build
COPY server/src/services/home/balanceBoardService/native ./balance-board
# Build the hardware worker from source for the image's Fedora ABI instead of
# copying a workstation binary whose linked libraries may not match.
RUN make -C balance-board

FROM architecture-check AS packaged-tools
ARG MEDIAMTX_VERSION=1.15.3
ARG MEDIAMTX_SHA256=cddc98d17f23689848d5a935151264e117cfb27cee2db87b5079b19572e4b48d
ARG NEOLINK_VERSION=0.6.2
ARG NEOLINK_SHA256=0cb963b44dca7ccc5333154092186e1536c687aef0e1ad119b7f310a7471dbbb
RUN --mount=type=cache,id=dnf-${FEDORA_VERSION}-packaged-tools,target=/var/cache/libdnf5,sharing=locked \
    dnf install -y --setopt=install_weak_deps=False --setopt=keepcache=True curl findutils tar unzip xz
WORKDIR /build/tools
# Each external artifact is pinned and checked before extraction. A changed or
# truncated upstream download therefore fails the image build instead of being
# silently promoted as the new production server.
RUN curl --fail --location --retry 3 \
      "https://github.com/bluenviron/mediamtx/releases/download/v${MEDIAMTX_VERSION}/mediamtx_v${MEDIAMTX_VERSION}_linux_amd64.tar.gz" \
      --output mediamtx.tar.gz \
    && echo "${MEDIAMTX_SHA256}  mediamtx.tar.gz" | sha256sum --check --strict \
    && tar -xzf mediamtx.tar.gz mediamtx \
    && install -D -m 0755 mediamtx /output/usr/local/bin/mediamtx
RUN curl --fail --location --retry 3 \
      "https://github.com/QuantumEntangledAndy/neolink/releases/download/v${NEOLINK_VERSION}/neolink_linux_x86_64_ubuntu.zip" \
      --output neolink.zip \
    && echo "${NEOLINK_SHA256}  neolink.zip" | sha256sum --check --strict \
    && unzip -q neolink.zip -d neolink \
    && neolink_binary="$(find neolink -type f -name neolink -print -quit)" \
    && test -n "${neolink_binary}" \
    && install -D -m 0755 "${neolink_binary}" /output/usr/local/bin/neolink

FROM fedora:${FEDORA_VERSION}@${FEDORA_DIGEST} AS runtime-base
ARG FEDORA_VERSION
ARG TARGETARCH
RUN test "${TARGETARCH}" = "amd64" || (echo "MultiRover server images support only linux/amd64." >&2; exit 1)
# Fedora's restricted ffmpeg-free build omits the libx264 encoder used by every
# replay output path. Enable RPM Fusion Free before installing runtime packages
# so the image receives the complete FFmpeg build instead of requiring replay
# code to work around a deployment-only codec omission.
RUN --mount=type=cache,id=dnf-${FEDORA_VERSION}-runtime,target=/var/cache/libdnf5,sharing=locked \
    dnf install -y --setopt=install_weak_deps=False --setopt=keepcache=True \
      "https://download1.rpmfusion.org/free/fedora/rpmfusion-free-release-${FEDORA_VERSION}.noarch.rpm"
# This is the runtime package set for everything except the TTS engines, which
# list theirs in their own Dockerfile. Build headers and compilers live in
# earlier stages, while media and Bluetooth libraries remain here because
# enabled services invoke them after startup. Weak dependencies are
# deliberately disabled: Fedora otherwise installs desktop portals, graphical
# themes, and GPU drivers that a headless server neither starts nor uses.
RUN --mount=type=cache,id=dnf-${FEDORA_VERSION}-runtime,target=/var/cache/libdnf5,sharing=locked \
    dnf install -y --setopt=install_weak_deps=False --setopt=keepcache=True \
      bluez \
      bluez-libs \
      ffmpeg \
      gstreamer1 \
      gstreamer1-plugins-bad-free \
      gstreamer1-plugins-base \
      gstreamer1-plugins-good \
      gstreamer1-rtsp-server \
      libcap \
      nodejs \
      python3 \
      shadow-utils \
      tini \
      wiiuse \
    --allowerasing \
    && useradd --uid 1000 --create-home --home-dir /home/multirover --shell /sbin/nologin multirover \
    && install -d -o multirover -g multirover -m 0755 /data /opt/multirover/server

WORKDIR /opt/multirover/server

# docker-bake.hcl supplies `tts`: runtime-base above plus every speech engine
# from server/src/services/chat/ttsService/providers/Dockerfile.
FROM tts AS runtime
ARG FEDORA_VERSION
WORKDIR /opt/multirover/server
# Headless Chromium and the emoji font draw replay sidebars from the web UI.
# They are installed after TTS because every speech engine builds on
# runtime-base, so a package change there rebuilds all of them.
RUN --mount=type=cache,id=dnf-${FEDORA_VERSION}-runtime,target=/var/cache/libdnf5,sharing=locked \
    dnf install -y --setopt=install_weak_deps=False --setopt=keepcache=True \
      chromium-headless \
      google-noto-color-emoji-fonts
COPY --from=server-dependencies /build/server/node_modules ./node_modules
COPY --from=native-workers /build/balance-board/balance_board_worker ./src/services/home/balanceBoardService/native/balance_board_worker
COPY --from=packaged-tools /output/ /
COPY --chmod=0755 server/mediamtx/rover-snapshot-writer.sh /usr/local/bin/rover-snapshot-writer.sh

# Only the audited Balance Board bridge receives its two required socket
# capabilities. Node and the rest of the application continue to run without
# ambient capabilities; Compose must also allow these capabilities when the
# optional Balance Board feature is used.
RUN setcap cap_net_admin,cap_net_bind_service+ep \
      ./src/services/home/balanceBoardService/native/balance_board_worker

# Frequently edited application files come after dependencies and tool checks,
# so server changes do not invalidate the large runtime dependency layers.
COPY --from=webui-build /build/server/public ./public
COPY server/index.js server/package.json server/package-lock.json ./
COPY server/src ./src
COPY server/assets ./assets
COPY server/prompts ./prompts
# Administrator recovery and media diagnostics are run inside the container.
COPY server/scripts ./scripts

ENV NODE_ENV=production \
    SERVER_DATA_DIR=/data \
    ROVER_SNAPSHOT_WRITER_BIN=/usr/local/bin/rover-snapshot-writer.sh

USER multirover
# Declaring the persistence boundary also protects direct `docker run` users:
# when no explicit host path or named volume is supplied, Docker still places
# `/data` on an anonymous volume rather than the replaceable image layer.
VOLUME ["/data"]
EXPOSE 65037/tcp 8080/tcp 8554/tcp 8000/udp 8001/udp 8189/tcp 8189/udp
# Use Node's built-in fetch so container readiness does not require curl or a
# second probe binary in the runtime image. The endpoint verifies the writable
# data mount and MediaMTX; reaching it already proves Node is accepting HTTP.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/health').then(response=>process.exit(response.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "index.js"]

# OCI metadata links the unversioned latest image to its source without
# introducing release numbers or additional image tags.
LABEL org.opencontainers.image.source="https://github.com/legop3/MultiRoombaRover" \
      org.opencontainers.image.title="MultiRoombaRover"
