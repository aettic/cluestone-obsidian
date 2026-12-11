# Cluestone

Manage Magic: The Gathering Commander decks in Obsidian. Create a deck, mark its commanders, and track each card's printing, set, collector number, language, finish, and quantity. Switch between the image gallery and the compact list. Select **Flip** on a double-faced card to see its other face.

## Use in Obsidian

1. Run `npm ci` and `npm run build` in the plugin folder.
2. Reload Obsidian and enable **Cluestone** under **Settings → Community plugins**.
3. Select **Cluestone** (the layers icon) in the ribbon or run **Cluestone: Open deck manager** from the command palette. Cluestone opens as a workspace tab. Use the tab menu to move or split it.
4. Select **New deck** and name your deck. Enable Scryfall search and images when you're ready to add cards.
5. Select **Add card**, search by name or with a query such as `t:dragon f:commander`, then select a result. Use **Browse printings** to pick an exact printing. Set its finish and quantity, then select **Add to deck**.

Each deck has a folder under `EDH/Decks` with a `Decklist.md` and a `Cards` subfolder. The plugin moves previous single-file deck notes to `EDH/Assets/Deck Backups` after migration. The card total includes commanders. You can save work in progress at any deck size.

## Deck status

Set **Deck status** when creating a deck or from the deck’s **More options → Deck settings** menu. **Work in progress** decks appear below your regular decks, including decks with another owner. **Ready** decks stay in their usual gallery group and display their status. To see retired decks, enable **Show archived decks** in the gallery filters. Deck status is saved in the deck note and can be set independently of the owner and **Theorycrafted** toggle.

## Card roles

Open a deck and expand **Card roles** below **Deck stats**. Select a count to see the matching cards. **Sort → Card role** places a card in every matching group. Counts use card quantities in the deck, including commanders. Maybeboard cards can be grouped by role when you expand it. In Card view, type a role and press **Enter** to add it, or select the **×** on a role to remove it. Each change saves immediately to that deck’s card note. Removing a Scryfall role excludes it for that card in that deck. Adding it back restores it. Custom roles and exclusions work offline and carry through to the deck’s counts and groups.

Cluestone uses Scryfall Tagger’s community tags for ramp, draw, removal, board wipes, recursion, and protection. Results are cached in `EDH/Assets/Card roles.json` and reused offline. When Scryfall access is enabled, Cluestone loads or refreshes the cache in the background on opening a deck. Requests contain role tags only, and matches are applied locally to your cards.

## Commander legality

An inset red border marks cards in the deck that Scryfall lists as banned or not legal in Commander, or whose total across printings exceeds the permitted copy limit. Hover over the border to see the reason. Basic lands and explicit copy-limit exceptions are accounted for. Tokens and Maybeboard cards do not count toward the deck’s limits.

With Scryfall access enabled, opening a deck checks format legality by sending printing IDs to Scryfall in batches, cached for the current session. With offline access, Cluestone uses any saved legality and checks copy limits locally.

## Maybeboard

Expand **Maybeboard** beneath the deck list to add or edit candidate cards. It follows the deck's gallery or list view. Cluestone saves the pool in `Maybeboard/Maybeboard.md` inside the deck's folder when you add the first card. Maybeboard cards stay out of the deck's card count and statistics.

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

In Deck view, expand **Tokens** and select **Identify tokens**. Cluestone checks the main deck, including commanders, for related tokens and rules that use game aids. It prefers equivalent printings from the source card’s set and adds one of each new match while preserving existing entries and quantities. Variable copies and effects that can create any token may still need a manual entry.

This action requires Scryfall access. It sends printing IDs and token or game aid search terms to Scryfall.

## Scryfall and privacy

Online access defaults to off. When enabled, searches send your query to the Scryfall API. Importing sends set codes and collector numbers, browsing printings sends the selected card's printing lookup, and card art is downloaded from Scryfall's image CDN into `EDH/Assets/Images`. Card faces are loaded on demand and refresh after seven days. Artwork fetched for deck covers refreshes after 30 days when requested through the artwork cache. An older vault copy can still display offline or when a refresh fails. Uncached card and artwork previews stay in memory for up to one hour. Cluestone can reuse those bytes when it saves an image to the vault. Scryfall receives the IP address associated with the requests. Deck names and complete deck lists are stored locally. You can turn off access in the plugin settings and continue viewing cached art and editing saved entries. Card data and images are provided by [Scryfall](https://scryfall.com/).

When online access is enabled, Card spotlight and Card details look up the printing’s rarity on Scryfall and request the matching full-color SVG from [MTG Vectors](https://github.com/Investigamer/mtg-vectors). GitHub receives the set code, rarity, and request IP address. Downloaded symbols are saved in `EDH/Assets/Images/Set symbols` and reused offline.

Use `npm run dev` for a watch build and `npm run lint` for lint checks.
