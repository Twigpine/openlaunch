# Project directory

`/projects` lists projects their own builders submit. No token is needed, listing is free, and a person approves every
project before it is public. Code: `app/src/lib/projects/`, `app/src/components/projects/`.

## The switch

The runtime secret `PROJECTS` (`fly secrets set PROJECTS=…` restarts the app, no rebuild):

| Value | What works |
|---|---|
| `invite` | Only `/projects/submit`, by its link (no navigation, no search engines), and the admin panel. Builders can list before the directory opens. |
| `on` | Everything: the directory, project pages, navigation, sitemap and counts. |
| anything else, or unset | Nothing public. Admins can still decide what was submitted. |

## Listing

- The builder signs the listing with a wallet whose openlaunch profile has a verified X account. The signature covers
  every stored field. A wallet may have 5 projects in any state.
- Links must be https on a public host name. The logo and banner must be uploaded to our image store.
- A project may link one token, only if the same wallet launched it on openlaunch. The page shows a link and no price.
- Once live, the text and pictures change at once. A new name, link, X account or token waits for an admin, and the page
  keeps the approved one until then (`bb_projects.proposed`).
- The builder can remove a project at any time. Editing it afterwards sends it for review again.
- A builder's unpublished projects are private: `POST /api/projects/mine` needs a signature.

## Review

`/admin` → Projects, in an admin session, each decision signed by that wallet: **approve**, **reject** (with a reason the
builder sees), **hide** (off the site and no longer editable, with a reason), **feature** and **unfeature**. A decision
names the version the admin read (`rev`): if the builder changed it meanwhile, the decision is refused and read again.
Nothing notifies admins of a new project yet, so look at the panel. It shows 50 at a time, waiting ones first.

Before approving: does the site work, is this really that project's own team, and does it promise returns to anybody?

## Order and counts

Featured projects first, then newest. **Views and clicks never change the order**, so there is nothing to win by faking them.

- **View**: a visitor opened the project's page, once per UTC day.
- **Click**: a visitor followed one of its links (site, source or X), once per 30 minutes.
- Each shows from 10 up. The builder and the admins see every count.
- A visitor is a hash of the address with the daily presence salt, mixed with the project. Bots and other sites' requests
  are refused. An hourly background job drops those rows once they are 2 days old, whether or not the directory is on; only plain daily totals stay (`bb_project_daily`). People behind one
  shared address count as one, so the numbers lean low. Set `PRESENCE_SALT` so every machine salts the same way.

`GET /api/projects` serves the live projects as JSON, 60 at a time (`category`, `offset`; `has_more` says there are more).
