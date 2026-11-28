# Shade Knitter

A personal, touch-friendly PDF pattern library and knitting companion. Import your
own designs or downloaded patterns, read them page by page, and keep a movable
place marker, row counter, and notes for each pattern. Progress is stored on the
server, so it is available from your other devices.

## Run

Install Node.js 20 or newer, then:

```sh
npm ci
npm start
```

Open http://127.0.0.1:3000. The application stores PDFs and progress in `data/`
(or the directory specified by `DATA_DIR`). Back up that directory to preserve
your library. PDFs are limited to 50 MB each.

To reach it from an iPhone or iPad on your tailnet, keep the server running and
use [Tailscale Serve](https://tailscale.com/kb/1312/serve) on the host:

```sh
tailscale serve --bg 3000
```

Open the HTTPS address reported by Tailscale on your device. Stop sharing with
`tailscale serve --bg --https=443 off`. Configure tailnet access controls so
only trusted devices can reach the service. Shade Knitter has **no login**;
anyone who can reach it can read, add, or remove patterns. It listens only on
localhost by default. `HOST` and `PORT` can override the listen address and
port, but do not expose it directly to the public internet.

## Using patterns

Choose **Import PDF** to add your own pattern from your device. To use Ravelry,
select **Open Ravelry** to open it in a separate browser tab or window, sign in
there, and download a pattern you have permission to use. Return to Shade
Knitter and import the downloaded PDF from Files. Ravelry controls its own
login and downloads; Shade Knitter does not access your Ravelry account or
automatically transfer downloads.

Select a pattern, use the page and row buttons, and drag the pink line or use
the accessible slider to mark your place. Add notes below the page. Progress
saves automatically; wait for “Progress saved” before closing the page.
The marker is one position per pattern, not a separate marker for each page.