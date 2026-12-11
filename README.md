# Cluestone

Cluestone is a place to manage your Magic: The Gathering Commander decks right from your Obsidian Vault. Create deck lists, track life points during a game at the table, and then record how the game went, what you learned, and what changes (if any) you may want to make to the deck. Cluestone supports deck building, as well as maintaining existing decks, playtesting or goldfishing your decks, and even tracking how your opponents' decks stack up against yours. Record wins and losses, and see your stats over time.

## A tour of Cluestone

### Home

Start here to open your decks, jump into a playtest, or pick up a game.

![Cluestone home](img/screenshot_1_home.jpg)

### Decks gallery

Browse your Commander decks and see each deck’s commander and status at a glance.

![Cluestone decks gallery](img/screenshot_2_decks_gallery.jpg)

### Deck view

Edit your decklist, choose card printings, and review the mana curve, card roles, and notes.

![Cluestone deck view](img/screenshot_6_deck_view.jpg)

### Opponent decks

Keep track of the decks you play against and review your record against them.

![Cluestone opponent decks](img/screenshot_3_opponents.jpg)

### Playtest

Choose a deck and start a solo practice game.

![Cluestone playtest](img/screenshot_4_playtest.jpg)

### Playtest battlefield

Draw cards, play permanents, and manage tokens and counters as you test how your deck plays.

![Cluestone playtest battlefield](img/screenshot_7_playtest_battlefield.jpg)

### Life tracker

Track life totals at the table and save the result to your game log.

![Cluestone life tracker](img/screenshot_5_tracker.jpg)

## Install in Obsidian

1. Open **Settings → Community plugins**. If prompted, select **Turn on community plugins**.
2. Select **Browse** and search for **Cluestone**.
3. Select **Install**, then **Enable**.

## Get started

1. Open the command palette and run **Cluestone: Open deck manager**. You can also find the Cluestone home button in the ribbon with the Layers icon.
2. Select **New deck** and give it a name.
3. To look up cards and printings, turn on **Scryfall search and images** in **Settings → Cluestone**.
4. Select **Add card**, search by name or with a query such as `t:dragon f:commander`, then select a result. Use **Browse printings** to pick an exact printing. Set its finish and quantity, then select **Add to deck**.

Each deck has a folder under `Cluestone/Deck` with a `Decklist.md` and a `Cards` subfolder. The card total includes commanders. You can save work in progress at any deck size.

## Deck status

Set **Deck status** when creating a deck or from the deck’s **More options → Deck settings** menu. **Work in progress** decks appear below your regular decks, including decks with another owner. **Ready** decks stay in their usual gallery group and display their status. To see retired decks, enable **Show archived decks** in the gallery filters. Deck status is saved in the deck note and can be set independently of the owner and **Theorycrafted** toggle.

## Card roles

Cluestone uses Scryfall Tagger’s community tags for ramp, draw, removal, board wipes, recursion, and protection, as provided for each card by default. However, you can add your own, and even remove these existing ones from particular cards if you don't want them. 

Open a deck and expand **Card roles** below **Deck stats**. Select a count to see the matching cards. Counts use card quantities in the deck, including commanders. Maybeboard cards can be grouped by role when you expand it.

In Card view, type a role and press **Enter** to add it, or select the **×** on a role to remove it. Each change saves immediately to that deck’s card note. Removing a Scryfall role excludes it for that card in that deck. Adding it back restores it. Custom roles and exclusions work offline and carry through to the deck’s counts and groups.

Results are cached in `Cluestone/Assets/Card roles.json` and reused offline. When Scryfall access is enabled, Cluestone loads or refreshes the cache in the background on opening a deck. Requests contain role tags only, and matches are applied locally to your cards.

## Commander legality

An inset red border marks cards in the deck that Scryfall lists as banned or not legal in Commander, or whose total across printings exceeds the permitted copy limit. Hover over the border to see the reason. Basic lands and explicit copy-limit exceptions are accounted for. Tokens and Maybeboard cards do not count toward the deck’s limits.

With Scryfall access enabled, opening a deck checks format legality by sending printing IDs to Scryfall in batches, cached for the current session. With offline access, Cluestone uses any saved legality and checks copy limits locally.

## Maybeboard

Expand **Maybeboard** beneath the deck list to add or edit candidate cards. It follows the deck's gallery or list view. Cluestone saves the pool in `Maybeboard/Maybeboard.md` inside the deck's folder when you add the first card. Maybeboard cards stay out of the deck's card count and statistics.

Status tags (such as Owned, Proxy, etc.), as well as Notes you enter, roles, and other features of the card stay consistent as a card is moved from the Maybeboard to the Deck, or vice-versa.

## Import a list

Open a deck and select **Import**. Paste one card per line and select **Check printings**.

```text
1x Trial of Agony (DSK) 0159
8x Forest (mh2) 489
1x Evolving Wilds (ecl) 264 *F*
1x Empress Galina (plst) INV-54
```

The importer checks each set and collector number against Scryfall and flags rows where the title or finish does not match the resolved printing. Set codes are case-insensitive. `*F*` means foil and `*E*` means etched foil. Select **Add to deck** to save, or **Add valid rows** to leave only the rows that need corrections in the editor. Imported cards go into the deck section. You can mark commanders with **Edit** afterward.

## Edit a deck note

Use **Deck details** in the deck manager to open the decklist in another tab. Edit the links under **Cards**, then select **Refresh** in the deck manager. A row looks like `- 1x [[Cards/sol-ring|Sol Ring]]`. Use `*F*` for foil, `*E*` for etched foil, and `*C*` at the end of a commander row. Each card note stores its printing information in Obsidian Properties and has room for your notes. Removing a link from the decklist keeps the card note and any notes you added.

To change a card's finish in its note, set `finishes` to a single value (`nonfoil`, `foil`, or `etched`) and select **Refresh** in Cluestone. When a card note represents copies in multiple finishes, the Decklist markers identify which finish each row uses. Editing a finish through Cluestone updates both the Decklist and the card note. The note's `availableFinishes` property keeps the printing's finish options available in the editor.

## Identify tokens

In Deck view, expand **Tokens** and select **Identify tokens**. Cluestone checks the main deck, including commanders, for related tokens and rules that use game aids (like The Monarch). It prefers equivalent printings from the source card’s set and adds one of each new match while preserving existing entries and quantities. Variable copies and effects that can create any token may still need a manual entry.

This action requires Scryfall access. It sends printing IDs and token or game aid search terms to Scryfall to fetch the artwork and requisite details.

## Scryfall and privacy

Online access defaults to off. When enabled, searches send your query to the Scryfall API. Importing sends set codes and collector numbers, browsing printings sends the selected card's printing lookup, and card art is downloaded from Scryfall's image CDN into `Cluestone/Assets/Images`. Card faces are loaded on demand and refresh after seven days. Artwork fetched for deck covers refreshes after 30 days when requested through the artwork cache. An older vault copy can still display offline or when a refresh fails. Uncached card and artwork previews stay in memory for up to one hour. Cluestone can reuse those bytes when it saves an image to the vault. Scryfall receives the IP address associated with the requests. Deck names and complete deck lists are stored locally. You can turn off access in the plugin settings and continue viewing cached art and editing saved entries. Card data and images are provided by [Scryfall](https://scryfall.com/).

When online access is enabled, Card spotlight and Card details look up the printing’s rarity on Scryfall and request the matching full-color SVG from [MTG Vectors](https://github.com/Investigamer/mtg-vectors). GitHub receives the set code, rarity, and request IP address. Downloaded symbols are saved in `Cluestone/Assets/Images/Set symbols` and reused offline.

## Development

Run `npm ci` to install development dependencies and `npm run build` to create the plugin bundle. Use `npm run dev` for a watch build and `npm run lint` to check the source.
