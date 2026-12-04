# Hope & Dignity Foundation Website

A responsive website with a password-protected editor for its text, images, contact information and donation details. The server stores content in SQLite and uploaded images on disk.

## Run locally

Requirements: Node.js 22.13 or newer.

1. In PowerShell, install the project dependencies:

   ```powershell
   npm.cmd install
   ```

2. Copy `.env.example` to `.env` and edit the new file. Set a unique admin password of at least 12 characters and a random session secret of at least 32 characters. Keep `.env` private.

   ```powershell
   Copy-Item .env.example .env
   notepad .env
   ```

3. Start the website:

   ```powershell
   npm.cmd start
   ```

4. Open `http://localhost:3000/admin` to sign in and edit the site. The public website is at `http://localhost:3000`.

The site editor supports JPG, PNG, GIF and WebP uploads up to 5 MB. Save text and uploaded image changes in the editor to publish them. Existing list entries (causes, projects, statistics, and so on) can be edited; the number of entries is fixed.

## Hosting and backups

Host this as a Node.js application, not as a static-only website. Use a host that provides persistent disk storage, set `ADMIN_PASSWORD`, `SESSION_SECRET`, and `NODE_ENV=production` as server environment variables, and enable HTTPS. The SQLite database is in `data/content.sqlite`; uploaded images are in `uploads/`. Back up both directories together. They are intentionally excluded from Git.

On Render, the server automatically trusts Render's single proxy so HTTPS admin sign-in works correctly.

On its first start, the server creates the SQLite database from `content-defaults.json`. Later edits are stored in the database; changing the defaults file does not overwrite saved content.
