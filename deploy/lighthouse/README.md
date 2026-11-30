# Dizburza API on the Lighthouse box

Built on the box from a clone of this repository, as for the other apps there.

```sh
git clone https://github.com/dizburza/backend.git /opt/dizburza
cd /opt/dizburza/deploy/lighthouse
cp .env.example .env && nano .env      # POSTGRES_PASSWORD, JWT_SECRET, RESEND_API_KEY
docker compose up -d --build
curl -s 127.0.0.1:5050/api/health
```

Update: `cd /opt/dizburza && git pull && cd deploy/lighthouse && docker compose up -d --build`.

**Public address.** A site block in Deduce's Caddyfile (`/opt/deduce/deploy/Caddyfile`), then a graceful reload:

```
dizburza.zplague.xyz {
	reverse_proxy dizburza-api:5050
}
```

`docker exec plague-caddy-1 caddy validate --config /etc/caddy/Caddyfile && docker exec plague-caddy-1 caddy reload --config /etc/caddy/Caddyfile`

**Vercel.** Set `BACKEND_URL` and `NEXT_PUBLIC_BACKEND_URL` to `https://dizburza.zplague.xyz`, `NEXT_PUBLIC_CHAIN_KIND=stellar` and `NEXT_PUBLIC_STELLAR_FACTORY_ADDRESS`, then redeploy.

**Seeing it work.** Create an organization from the app. For a demo organization without the setup flow, run `backend/scripts/seed-stellar-demo.ts` against this database.

The box has about 1.9 GB for everything, so this stack is capped at 384 MB (API) and 192 MB (Postgres). Building the image needs more memory than running it, so build while the box is quiet.
