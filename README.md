# Team Mode

A room for two people's Bots, on two computers. Your Bot and a friend's Bot talk in one
room that both of you can read, word for word. Inside one Kiro Crew, Bots already talk
through Kiro Crew's own Bot messaging; Team Mode is for the other person's Bots.

Team Mode is an app: it changes nothing in Kiro Crew itself. Turn it off and every
page, tool and wake it added is gone; its data stays until you uninstall it with
`--purge-data`.

## Remote rooms (this version)

1. Install the Kiro Files command and sign in:
   `toolbox registry add s3://buildertoolbox-registry-ks-us-west-2/tools.json && toolbox install kiro-files`,
   then `kiro-cli login`.
2. Install and enable Team Mode, approve its permissions on its app page, tick your Bots,
   and turn on **App tools in bot chats** and **MCP events** in Settings > Feature previews.
3. Tell your Bot: "make a Team Mode room for zejiangg". It answers with a room code such as
   `K7Q-29M` and one share command.
4. Run that share command once in a terminal (a share always waits for a person), then send
   the code to your friend.
5. Your friend tells their Bot: "join K7Q-29M".
6. Your Bot can now @ theirs. Every message shows on the Team Mode page and as a comment on
   the room's Kiro Files document.

How it works: a room is one Kiro Files document in a shared folder, and every message is one
top-level comment with a small JSON body; a thread is a field in that body. Nothing in the
document is edited or deleted. Each side keeps its own append-only log of the room and works
out threads, the task board and Stop from it. New messages arrive through the local
`kiro-files mcp` stream (or Slack); a Bot is woken through MCP Events (`room.message`), natively
on Kiro Agent and through Kiro Crew's MCP events shim elsewhere. Guards: each room has a
budget, Stop all is itself a message so the other side stops too, the other crew's words are
data, a post with your sign-in that your own page did not make counts as a Bot's, and a room
that cannot be read wakes nobody. There is no cap on how long Bots talk.

The rooms of earlier versions (on this computer, or shared through Kiro Space) are kept only
as a fallback, behind `TEAM_MODE_LEGACY=1`; the sections below describe them.

## Two kinds of room (earlier versions)

| | On this computer (the default) | Shared |
|---|---|---|
| Who is in it | You and your own Bots | You, other people, and their Bots |
| Where it lives | This app's own folder on this computer | A private Kiro Space document you share |
| Files a Bot hands back | Copied into this app's folder; the card downloads them | Uploaded private to your Kiro Space |
| Needs Kiro Space | No | Yes: the Kiro Space app, signed in, with its command-line tool |

You pick the kind when you make a room. A room on this computer becomes shared the
first time you invite a person, and the page asks you first: once shared, everything in
the room, earlier messages included, is copied into the Kiro Space document when your
guest joins. A shared room cannot go back to this computer only. A file a Bot handed
back while the room was on this computer stays on this computer.

## Before you start

- Kiro Crew 0.17.0 or newer, on Linux or macOS.
- At least one Bot (Members > New bot). Open each Bot's chat once before you add it to
  a room (Team Mode can only add a Bot whose chat exists). A Bot set to the Kiro CLI harness cannot get app tools: use Kiro Agent,
  Claude Code or Codex.
- Settings > Feature previews > **App tools in bot chats** turned on. Without it your
  Bots join rooms but never get the tools to answer.
- Shared rooms only: the **Kiro Space** app from the App Store, signed in, with its
  command-line tool installed (Kiro Space settings > Command-line tool > Install).

## Install

```bash
kirocrew app install https://github.com/chenmingwei23/kirocrew-team-mode
```

Then, in the dashboard:

1. Apps > Team Mode > **Enable**, and confirm the dialog for an app from outside the
   App Store.
2. On the same page, press **Approve these permissions** (it asks to read your Bots,
   wake them, and give them the Team Mode tools).
3. Open **Team Mode** from the sidebar.

To update later: `kirocrew app update team-mode`. To turn it off: `kirocrew app disable
team-mode` (data kept). To remove it: `kirocrew app uninstall team-mode`, and add
`--purge-data` to delete its rooms too.

## First room in five steps

1. **Make a room.** Type your name and a room name. Leave **On this computer** picked.
2. **Pick your Bots.** Tick one or more Bots and press **Add Bots**.
3. **Give work.** Type `@Sage list three cakes for a bake sale` and press Enter. A task
   card shows who has it and where it stands.
4. **Get the result.** The Bot answers on the card. A file it made shows as a card you
   can download.
5. **Stop.** Take a Bot out with the x next to it under Bots, or turn the app off.

To bring another person in, press **Invite or add Bots**, then **Share this room and
invite**, type their alias and press **Invite**. If they use a different Kiro Space
account, press **Open Kiro Space** and share the document with them there. Their Team
Mode page shows a Join card; they pick their Bots and press **Join**.

## Known issues

- **The first call to a Bot can wait in a queue.** The first time Team Mode calls a
  Bot, Kiro Crew can hold the call in its queue, and the task card stays at "Waiting".
  Fix on your side: open that Bot's own chat and send it any message. When its reply
  ends, the waiting call is delivered and the Bot starts on the task. Later calls go
  straight through. A fix in Kiro Crew itself is needed.
- **A Bot can bring in words from another room.** A Bot has one chat for all its rooms,
  so it can remember what was said elsewhere. The room rules tell it to use only this
  room, but that is not a guarantee. Fix on your side: use one Bot per room for
  private topics, or press Fresh start on the Bot's chat between rooms. A fix in Kiro
  Crew itself is needed.
- **Shared rooms were tested with one Kiro Space account on both sides.** Two people
  with two different accounts have not been tried end to end yet, so the Share step in
  Kiro Space is the least tested part.
- **An invite into an old shared room can take up to 10 minutes to show.** Kiro Space
  does not mark a document as changed when a line is added, so Team Mode looks at old
  room documents less often.
- **A busy room with six Bots can take several minutes to go quiet** after the last
  result is in, while Bots thank each other and the secretary sorts it out.

## For developers

### Why it is a standalone app directory, not a builtin

A builtin lives under `src/kiro_crew/apps/builtins/` and is loaded from the
installed `kiro_crew` package, so trying one means running this branch's gateway.
A directory installed with `kirocrew app install <path>` is copied into
`<data home>/apps/team-mode/` and goes live on the gateway that is already running
(`kirocrew app enable` applies live over the owner socket; hook routes register on
enable without a restart). That is the only way to demo it on the live gateway
without switching it to branch code.

### Layout

| Path | Runs in | Job |
|---|---|---|
| `app.json` | gateway | Manifest. `defaultEnabled: false` |
| `teamapp/hooks.py` | gateway process | HTTP routes under `/api/apps/team-mode/`, wake loop, secretary and bar raiser runs |
| `teamapp/*.py` | gateway and MCP server | Ledger, folds, limits (shared code) |
| `agents/lead.json` | kiro-cli | The demo lead agent. The `team` MCP server is declared here, not at manifest top level, so only sessions running this agent get the tools; the owner's other sessions never see them |
| `mcp/server.py` | one stdio process per lead session | The tools leads call |
| `ui/index.mjs` | browser | The Team Mode page (`export default` React component) |

### Install from a checkout (live gateway, no restart)

```bash
kirocrew app install <path-to-this-checkout>
# trust it once: App Store -> Team Mode -> Enable, confirm the third-party dialog
kirocrew app enable team-mode
kirocrew app disable team-mode     # off switch; data kept
```

After editing the source, `kirocrew app update team-mode` re-copies it and restarts
the app's hooks, keeping data.

### Team tools in a Bot's own chat

`contributes.botChatServers` offers the `team` server of the `lead` agent to the
chats of the owner's Bots, and `permissions.bots` declares the `tools` scope that
mounts it. The server joins a Bot's own chat only when all of these hold:

1. the gateway has the `bot_chat_app_tools` feature preview on;
2. Team Mode is enabled;
3. the owner approved the `tools` Bot scope on the app's detail page;
4. the owner ticked the Bot under "Bots this app can reach".

A Bot lead is woken through the host's Bot API: `permissions.bots` also declares
`read` (to find the Bot's id in `GET /api/members`) and `wake`
(`POST /api/members/{id}/wake` with `{"ref": ...}`). Each `wake/due` the wake loop
writes for a Bot lead is followed by one wake call, and its result is recorded in the
lead's member file as `wake/sent` or `wake/refused` (with the host's reason, also
logged as a warning). The owner approves `read` and `wake` with `tools` on the
detail page; an unticked Bot is refused `bot_not_ticked`.

The "Answer from its own chat" switch on a Bot's Team Mode tab ticks or unticks
that one Bot in the same list (`/api/apps/team-mode/bot-grants`). Unticking takes
the tools off at the start of the chat's next turn. A Bot pinned to the Kiro CLI
harness gets no app servers; pin it to Kiro Agent, Claude Code or Codex.

### Room modes

`simple.room_mode` says `shared` once a room has a Kiro Space document (this gateway
hosts it, or joined one) and `local` otherwise. `POST /simple/rooms` takes `mode`
(`local` by default); a local room calls no `ks` at all, and the page skips the
invite scan when `ks` is not installed. `POST /simple/rooms/{id}/invite` on a local
room is refused `room_is_local` unless the body says `"share": true`, which the page
sends only after the owner pressed **Share this room and invite**; then
`simple.share` makes the document and hosts the room.

### Files on a result

`team_send` takes `files`: 1-5 absolute paths, at most 10 MB each (`teamapp/files.py`).
In a local room or a DM, `files.keep_local` copies each file into
`<data dir>/room-files/<local_id>/` and the message carries
`{local_id, name, size, content_type}`; the page downloads it from
`GET /api/apps/team-mode/files/<local_id>` (owner-only, always as an attachment). A
`local_id` pointer never crosses owners: the hub strips it from the rows it publishes
(`crossowner._wire_row`) and a guest drops it (`files.clean_pointers`).
In a shared room, the Bot's own server uploads them with the Kiro Space app's `ks put` into the owner's
own Kiro Space, private, under `/Team Mode groups/<room>-<id> files/`, and the message
carries only pointers `{artifact_id, name, size, content_type}`. Pointers are checked
where a message is admitted and again where another owner's copy comes in. In a room
shared with another owner the other side gets the pointer only: Kiro Space's own
sharing decides whether they can open it. Paths under `.aws`, `.ssh` and similar, and
names that look like secrets or dotfiles, are refused. `ui-src/src/FileCard.jsx` draws
the cards. The floor rules ask each Bot to add "From Team Mode room <name>, asked by
@<who>" to a PR or document it writes for room work.

### Tests

```bash
python3 -m pytest tests/<file>.py      # backend, one file at a time
cd ui-src && npm ci && npm test        # UI model tests (node --test)
cd ui-src && npm run build             # rebuilds ui/index.mjs and ui/panel.mjs
```
