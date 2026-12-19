This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Neon credentials and recovery

Set the app's `DATABASE_URL` to a dedicated runtime login. Provision [the runtime role](scripts/grant-runtime-role.sql) on a test branch first. Create a fresh login without `neon_superuser`, grant it membership in `fitnesswynk_runtime`, and verify the app's workflows before switching Vercel. The runtime login should have no other role memberships or ownership of app tables. Keep the old deployment and credential available until the new deployment passes its checks.

Use a direct Neon connection for migrations. Set `MIGRATION_DATABASE_URL` in the shell or in the git-ignored `.env.migrations.local`. Keep this credential in the operator's environment. `npm run migrate:status` previews pending migrations and `npm run migrate` applies them.

Neon Free offers up to six hours of point-in-time recovery. Keep a separate encrypted backup for recovery when Neon is unavailable. [Neon recovery documentation](https://neon.com/docs/postgres/backup-restore/branch-restore)

### Encrypted backups and offline restore

Use a direct PostgreSQL connection and a dedicated read-only backup login. Set `BACKUP_DATABASE_URL`, `BACKUP_RECIPIENT`, `BACKUP_OUTPUT_DIR`, `AGE_EXE`, and `POSTGRES_BIN_DIR` in a private configuration file outside the repository. The recipient is the public age key. If libpq needs an explicit trust bundle, set `POSTGRES_CA_FILE` to a trusted CA bundle. Remote backup connections require verified TLS.

```powershell
node --env-file="C:/path/to/private/backup.env" scripts/database-backup.mjs backup
```

Upload the finished `.dump.age` file to the private **FitnessWynk Backups** folder in Google Drive. Keep the recovery key in a separate secure location. The backup process needs only the public key, and only the finished encrypted file belongs in Drive. Check that Drive displays the file after uploading it.

To recover without Neon, download the latest encrypted file and use PostgreSQL on a separate computer or a local test database. Create a fresh database on `127.0.0.1` named `fitnesswynk_restore_<suffix>`, then set `RESTORE_DATABASE_URL` to that database and provide the recovery key:

```powershell
node scripts/database-backup.mjs restore "C:/path/to/backup.dump.age" "C:/safe/key/recovery-key.txt"
```

The restore command verifies that the target is empty and restores it in one transaction. Check the restored member, payment, attendance, and audit records before using the recovered database for the live app.
