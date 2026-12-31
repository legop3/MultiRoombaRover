# syntax=docker/dockerfile:1

# TTS Provider Image
# Purpose: Installs every speech engine on top of the shared runtime base.
# Scope: docker-bake.hcl supplies `runtime-base` from the main Dockerfile and
# hands this file's result back to it as `tts`.
#
# Each provider has its own stage, so changing or adding one leaves the others
# cached. To add a provider, copy a stage and add its COPY line at the end.
#
# The shared locked DNF cache also makes the installers run one at a time,
# which keeps several engine compiles from exhausting a CI runner.

FROM runtime-base AS chromegtts
RUN --mount=type=bind,source=chromegtts,target=/tmp/provider \
    --mount=type=cache,id=dnf-tts,target=/var/cache/libdnf5,sharing=locked \
    bash /tmp/provider/install.sh

FROM runtime-base AS coqui
RUN --mount=type=bind,source=coqui,target=/tmp/provider \
    --mount=type=cache,id=dnf-tts,target=/var/cache/libdnf5,sharing=locked \
    bash /tmp/provider/install.sh

FROM runtime-base AS dectalk
RUN --mount=type=bind,source=dectalk,target=/tmp/provider \
    --mount=type=cache,id=dnf-tts,target=/var/cache/libdnf5,sharing=locked \
    bash /tmp/provider/install.sh

FROM runtime-base AS espeak
RUN --mount=type=bind,source=espeak,target=/tmp/provider \
    --mount=type=cache,id=dnf-tts,target=/var/cache/libdnf5,sharing=locked \
    bash /tmp/provider/install.sh

FROM runtime-base AS flite
RUN --mount=type=bind,source=flite,target=/tmp/provider \
    --mount=type=cache,id=dnf-tts,target=/var/cache/libdnf5,sharing=locked \
    bash /tmp/provider/install.sh

FROM runtime-base AS gnuspeech
RUN --mount=type=bind,source=gnuspeech,target=/tmp/provider \
    --mount=type=cache,id=dnf-tts,target=/var/cache/libdnf5,sharing=locked \
    bash /tmp/provider/install.sh

FROM runtime-base AS ivona
RUN --mount=type=bind,source=ivona,target=/tmp/provider \
    --mount=type=cache,id=dnf-tts,target=/var/cache/libdnf5,sharing=locked \
    bash /tmp/provider/install.sh

FROM runtime-base AS mbrola
RUN --mount=type=bind,source=mbrola,target=/tmp/provider \
    --mount=type=cache,id=dnf-tts,target=/var/cache/libdnf5,sharing=locked \
    bash /tmp/provider/install.sh

FROM runtime-base AS pico
RUN --mount=type=bind,source=pico,target=/tmp/provider \
    --mount=type=cache,id=dnf-tts,target=/var/cache/libdnf5,sharing=locked \
    bash /tmp/provider/install.sh

FROM runtime-base AS piper
RUN --mount=type=bind,source=piper,target=/tmp/provider \
    --mount=type=cache,id=dnf-tts,target=/var/cache/libdnf5,sharing=locked \
    bash /tmp/provider/install.sh

FROM runtime-base AS pockettts
RUN --mount=type=bind,source=pockettts,target=/tmp/provider \
    --mount=type=cache,id=dnf-tts,target=/var/cache/libdnf5,sharing=locked \
    bash /tmp/provider/install.sh

FROM runtime-base AS retropack
RUN --mount=type=bind,source=retropack,target=/tmp/provider \
    --mount=type=cache,id=dnf-tts,target=/var/cache/libdnf5,sharing=locked \
    bash /tmp/provider/install.sh

FROM runtime-base AS rhvoice
RUN --mount=type=bind,source=rhvoice,target=/tmp/provider \
    --mount=type=cache,id=dnf-tts,target=/var/cache/libdnf5,sharing=locked \
    bash /tmp/provider/install.sh

FROM runtime-base AS rsynth
RUN --mount=type=bind,source=rsynth,target=/tmp/provider \
    --mount=type=cache,id=dnf-tts,target=/var/cache/libdnf5,sharing=locked \
    bash /tmp/provider/install.sh

# Copying only the package lists keeps other provider edits from rerunning the
# shared install below.
FROM scratch AS package-lists
COPY --parents */runtime-packages.txt /

# Only provider directories are copied out of the stages above, so system
# packages an engine loads at runtime are installed here for the final image.
FROM runtime-base AS runtime-packages
RUN --mount=type=bind,from=package-lists,target=/tmp/providers \
    --mount=type=cache,id=dnf-tts,target=/var/cache/libdnf5,sharing=locked \
    cat /tmp/providers/*/runtime-packages.txt \
      | xargs dnf install -y --setopt=install_weak_deps=False

FROM runtime-packages AS tts
# Each stage holds only its own provider in this directory. --link keeps every
# layer independent, so servers download only the providers that changed.
ARG tts_dir=/usr/local/lib/roverd/tts
COPY --link --from=chromegtts ${tts_dir} ${tts_dir}
COPY --link --from=coqui ${tts_dir} ${tts_dir}
COPY --link --from=dectalk ${tts_dir} ${tts_dir}
COPY --link --from=espeak ${tts_dir} ${tts_dir}
COPY --link --from=flite ${tts_dir} ${tts_dir}
COPY --link --from=gnuspeech ${tts_dir} ${tts_dir}
COPY --link --from=ivona ${tts_dir} ${tts_dir}
COPY --link --from=mbrola ${tts_dir} ${tts_dir}
COPY --link --from=pico ${tts_dir} ${tts_dir}
COPY --link --from=piper ${tts_dir} ${tts_dir}
COPY --link --from=pockettts ${tts_dir} ${tts_dir}
COPY --link --from=retropack ${tts_dir} ${tts_dir}
COPY --link --from=rhvoice ${tts_dir} ${tts_dir}
COPY --link --from=rsynth ${tts_dir} ${tts_dir}
