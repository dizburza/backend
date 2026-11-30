# Dizburza API on the Lighthouse box

The image is built by GitHub Actions (`.github/workflows/publish-image.yml`) and pulled here, as for shelterflex. The box needs this folder's compose file and a `.env`, not the source.

```sh
sudo mkdir -p /opt/dizburza && cd /opt/dizburza
# copy docker-compose.yml and .env.example here, then:
cp .env.example .env && nano .env      # POSTGRES_PASSWORD, JWT_SECRET, RESEND_API_KEY
docker compose pull && docker compose up -d
curl -s 127.0.0.1:5050/api/health
```

If the package is private, log in once: `echo <token> | docker login ghcr.io -u <github user> --password-stdin` with a token that has `read:packages`.

Update: `cd /opt/dizburza && docker compose pull && docker compose up -d`. To pin a build, set `API_TAG=sha-<short commit>` in `.env`.

**Public address.** A site block in Deduce's Caddyfile, then a graceful reload:

```
dizburza.zplague.xyz {
	reverse_proxy dizburza-api:5050
}
```

`docker exec plague-caddy-1 caddy validate --config /etc/caddy/Caddyfile && docker exec plague-caddy-1 caddy reload --config /etc/caddy/Caddyfile`

**Vercel.** Set `BACKEND_URL=https://dizburza.zplague.xyz`, `NEXT_PUBLIC_BACKEND_URL` the same, `NEXT_PUBLIC_CHAIN_KIND=stellar` and `NEXT_PUBLIC_STELLAR_FACTORY_ADDRESS`, then redeploy.

**Seeing it work.** Create an organization from the app. For a demo organization without the setup flow, run `backend/scripts/seed-stellar-demo.ts` against this database.

The box has about 1.9 GB for everything, so this stack is capped at 384 MB (API) and 192 MB (Postgres).
