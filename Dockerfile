FROM node:22-bookworm-slim AS web
WORKDIR /web
COPY web/ ./
RUN mkdir -p dist && if [ -f package.json ]; then npm ci && npm run build; fi

FROM elixir:1.19 AS build
ENV MIX_ENV=prod
WORKDIR /app
RUN mix local.hex --force && mix local.rebar --force
COPY server/mix.exs server/mix.lock ./
RUN mix deps.get --only prod && mix deps.compile
COPY server/config config
COPY server/lib lib
COPY server/priv priv
COPY --from=web /web/dist/ priv/static/
RUN mix compile && mix release

FROM debian:trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends libstdc++6 openssl libncurses6 locales ca-certificates \
  && rm -rf /var/lib/apt/lists/* && sed -i '/en_US.UTF-8/s/^# //g' /etc/locale.gen && locale-gen
ENV LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 MIX_ENV=prod PHX_SERVER=true ECTO_IPV6=true
WORKDIR /app
COPY --from=build /app/_build/prod/rel/awards ./
CMD ["sh", "-c", "bin/awards eval Awards.Release.migrate && exec bin/awards start"]
