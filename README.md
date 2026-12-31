<img src="dashboard/pwa/icon.svg" width="96" alt="H3 Deck logo">

# H3 Deck

A [T3](https://github.com/pingdotgg/t3code)-inspired workspace for Hermes Agent. Open your Hermes conversations by project, track model spending and pick up work on your phone or computer. Built independently by [HandsFold](https://handsfold.com/).

[![Watch the 28-second H3 Deck demo](docs/screenshots/demo-poster.jpg)](https://github.com/Topxl/h3-deck/releases/download/v0.5.7/h3-deck-demo-en.mp4)

[Watch the demo](https://github.com/Topxl/h3-deck/releases/download/v0.5.7/h3-deck-demo-en.mp4) · [Install H3 Deck](#install-in-one-command)

## Install in one command

With Hermes Agent 1.1.2 or later and Git, install from this repository:

```sh
hermes plugins install https://github.com/Topxl/h3-deck --enable
```

- **Classic Dashboard:** start `hermes dashboard` or restart it if it was already running, then open **H3 Deck** in the sidebar.
- **Hermes Webapp:** open **Hermes Market → Installed**, switch on **Desktop** on the H3 Deck card, then open **H3 Deck** in the sidebar.

The repository includes the frontend assets, so installation needs no frontend build.

If you installed the app when it was called QG for Hermes, run `hermes plugins update hermes-qg`. H3 Deck uses the same plugin ID and profile data.

### Install from your browser

Open **H3 Deck** in the Hermes Webapp or the classic Dashboard over HTTPS, or on localhost on the machine running Hermes. Select **Install H3 Deck** and follow your browser's prompt. On iPhone or iPad, use Safari's **Share → Add to Home Screen**. The icon opens H3 Deck on that Hermes server with the usual sign-in and profile selector. A phone needs an HTTPS address it can reach, such as an authenticated private network URL for your Hermes server. Chat and the other live views require a connection to that server.

## What you can do

- **Chat:** search and resume Hermes conversations, sync drafts, attach files, download original photos, dictate with the profile's transcription engine and listen with a local browser voice or the profile's configured speech engine.
- **Settings:** choose the default model, adjust the interface and reading speed, or enable answer notifications for this browser. Use dictation with your Hermes transcription configuration.
- **Your ideas:** open a new round from your project notes and active Kanban tickets, leave feedback and explicitly start work in Chat.
- **Spending:** see usage by model, day, project and routine. Check quota windows reported by configured providers.
- **Tasks:** create a paused routine, edit its schedule and instructions, suspend or resume it, run it on demand and open its run history.
- **Activity:** browse projects on the grid or canvas, expand active agent cards, attach project links, open the project tree and find older or archived conversations.
- **Health:** check the gateway and the state of configured platforms. On first open, H3 Deck Doctor checks local profile storage and speech settings and runs a small, tool-free test with the connected Hermes model once available. The local repair also runs before a model is connected and prepares missing H3 Deck project and canvas tables. Health checks the responses from seven read routes and reports unreachable services, incomplete replies and settings that need attention.

![Activity canvas showing two example agents running, with the GitHub card expanded](docs/screenshots/activity-canvas.png)

The gallery shows example projects and sample usage figures. The logos identify the apps in the examples. [GitHub](https://github.com/logos) · [Obsidian](https://obsidian.md/brand) · [Telegram](https://telegram.org/press) · [Home Assistant](https://www.home-assistant.io/)

| Phone layout | Chat | Spending | Settings |
| --- | --- | --- | --- |
| ![Telegram agent card expanded on a phone](docs/screenshots/activity-phone.png) | ![A project conversation](docs/screenshots/chat.png) | ![Model usage and spending](docs/screenshots/spending.png) | ![Model and display settings](docs/screenshots/settings.png) |

If H3 Deck helps with your Hermes workflow, open the [project on GitHub](https://github.com/Topxl/h3-deck) and click **Star**, or visit [@Topxl](https://github.com/Topxl) and click **Follow**.

## Profile data

H3 Deck reads session history, workspaces, usage, configured platform and model status, and open Kanban work from the current Hermes profile. The project tree lists entries under the selected project directory. Project labels, saved URLs, canvas positions, drafts, original attachments, idea decisions and Doctor reports live in the profile's plugin data directory.

Hermes controls sign-in and sends chat and idea requests to the profile's configured model provider. On first run, Doctor sends that provider a short request containing check states. The request has no tools. Dictation and read-aloud can send audio or text to remote speech providers when configured in Hermes. Routine changes and manual runs use the Hermes scheduler. Opening a project URL navigates to the address you saved. H3 Deck adds no telemetry.

Hermes executes the chat. Browser notifications work while an eligible browser tab remains open. The validator flags internal Hermes imports for Marketplace review. See the [Marketplace submission notes](docs/marketplace/submission.md).

## Development

Install from a local Git checkout with `hermes plugins install "file://$PWD" --enable`.

```sh
python3 scripts/build.py
scripts/check.sh --install
```

`scripts/build.py` bundles the H3 Deck views into the two plugin entries. The install check uses an isolated Hermes profile and checks the files installed from Git against the checkout.

## License

H3 Deck code is licensed under [MIT](LICENSE). The bundled DM Sans font is covered by the [SIL Open Font License](dashboard/fonts/OFL.txt). Product names and marks belong to their respective owners.
