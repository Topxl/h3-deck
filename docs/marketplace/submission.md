# Hermes Marketplace submission

## Prepare the catalog entry

1. Choose the public GitHub repository and the terms under which to publish QG. Publish the reviewed plugin source, including the screenshots, and record the full Git commit SHA. Verify that an anonymous clone can fetch that pin.
2. Copy [`hermes-qg.yaml.in`](hermes-qg.yaml.in) to `plugin-catalog/hermes-qg.yaml` in a fork of `NousResearch/hermes-agent`. Replace `@OWNER@`, `@REPO@` and `@SHA@` with the public repository owner, name and full commit SHA. Use the maintainer's handle if it differs from the owner. Keep the version and minimum Hermes version in sync with the pinned `plugin.yaml`.
3. Check the entry with `python3 scripts/validate_plugin_catalog.py plugin-catalog/hermes-qg.yaml` in the Hermes checkout. In a separate Hermes Python environment and test profile, run `hermes plugins validate /path/to/pinned/plugin --require-sdk --install-deps` and `hermes plugins manifest /path/to/pinned/plugin --check`. Match the entry's capability declaration to the pinned manifest and include the validation output in the PR.
4. Submit the entry for review using the draft below. After it appears in the public catalog, install it into a clean profile with `hermes plugins install hermes-qg --enable`. Verify the Marketplace install action and open QG on that host. On Webapp, enable **Desktop** for QG under **Hermes Market → Installed** if necessary.

[Hermes submission guide](https://hermesagent.com/docs/developer-guide/plugins/catalog-submission)

## Catalog PR draft

**Title**

Add QG for Hermes to the community plugin catalog

QG brings a T3 Code-style project workspace to Hermes Agent. Resume project conversations, dictate or attach a photo in Chat, follow model spending and manage Hermes routines. Browse projects on a canvas or phone-style app grid. QG Doctor checks the active profile on first open. The entry pins the cover, gallery and README to the same commit as the plugin. The gallery uses official app marks as labels for example projects.

**Data access and side effects**

QG uses the active Hermes profile to list and search sessions, read transcripts, workspaces, usage and account limits, inspect configured platform health, and read open Kanban work. It supports session actions from the UI. Drafts, original attachments, saved project metadata, idea selections and Doctor results live in the plugin's profile data. The project tree lists files under selected project directories. Saved project URLs open on user action.

Chat and idea generation call the configured Hermes model. Selecting an idea starts work only when the user presses **Launch**. The first-run Doctor prepares or repairs QG's own storage and sends the configured model one bounded, tool-free diagnostic request containing check states. Dictation and read-aloud can send audio or text to remote speech providers if configured in Hermes.

Routine edits, schedule changes and manual triggers use the Hermes scheduler. QG adds no telemetry or additional runtime dependencies and registers no agent tools, hooks or middleware.

**Compatibility and review**

The English release ZIP was installed in an isolated Hermes 1.1.2 profile on Linux. The Classic Dashboard was exercised at phone and desktop screen sizes, including Chat drafts with a photo and a simulated route failure reported by Doctor. Webapp, native Desktop and the live Marketplace button still need verification for this release.

The plugin entry point uses `hermes_sdk.Plugin`. The standalone Dashboard API adapter still imports some undocumented Hermes handlers for session actions, projects and workspaces, usage, scheduler, Kanban, audio and request scoping. The validator surfaces these under rule 9 for review. QG leaves Hermes core handlers intact.

## SDK request draft

**Title**

Document read-only Desktop plugin access to workspaces and usage aggregates

A project and conversation dashboard needs the same authenticated, profile-scoped results as the Classic Dashboard. On the Desktop SDK, `ctx.rest()` is confined to the plugin's namespace. The published session RPCs already cover listing sessions and resuming and paging through transcripts. The public session service covers full-text search.

Could Hermes document stable Desktop integration points for these two reads?

- **Projects and workspaces.** Return configured project roots (including projects without sessions) and discovered roots, without triggering a repository scan. Session `cwd` and `workspace` are useful for grouping conversations but only cover roots with conversations. The documented legacy project RPCs can be unavailable on some gateways.
- **Usage analytics.** Return the current profile's daily and per-model totals for a date range with reported costs, estimates and unknown prices distinguished, including auxiliary model calls. The public read-only storage port exposes the source aggregates. A stable host-level response would let plugins match the Dashboard's aggregation and attribution across Hermes updates.

These can reuse the existing Dashboard behavior. The host should continue to derive the profile from the authenticated request.

## Launch copy

**GitHub description**

A T3 Code-style workspace for Hermes Agent. Project chat, model spending and an infinite canvas. Built by HandsFold.

**Hermes community post**

I built **QG for Hermes**, a T3 Code-style workspace for Hermes Agent. I can pick up a project conversation on my phone where I left off on my computer, with dictation, photo attachments, model spending and a first-run setup check.

Open the [Hermes Market listing](https://hermesagent.com/marketplace/hermes-qg) and choose **Install**. Then open **QG** in your Hermes dashboard.

Built by [HandsFold](https://handsfold.com/).
