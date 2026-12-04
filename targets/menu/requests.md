# Menu costing: requests

I own two bistros. Our food costs went up a lot this year and I no longer know which dishes still make money. I want
an app where the kitchen keeps what each dish is made of, and it tells me what the dish costs us and what we keep.

We buy ingredients. Each has a name (no two the same), the unit we buy it in (kilo, litre or each) and what one unit
costs us in euros (more than zero, at most 1000, in whole cents). Prices change every week, so we update them often.
An ingredient that is used in a dish can't be removed.

A dish has a name (no two the same), its section of the menu (starter, main, dessert or drink) and its menu price in
euros (more than zero, at most 500, in whole cents). Its recipe is a list of lines: an ingredient and how much of it
goes in, in that ingredient's unit (more than zero and at most 100, up to three decimals, like 0.125 kilo). An
ingredient appears once in a recipe at most. Each line shows what it costs: the amount times the ingredient's price,
rounded to the cent. The dish shows what it costs us (its lines added up), how many lines it has, its margin (what we
keep out of the price, as a percentage of the price, rounded to two decimals) and whether that margin is below 65%,
which is our floor. When an ingredient's price changes, every dish that uses it shows the new cost and margin straight
away.

A dish is a draft while we work on it. We put it on the menu when it's ready, but never a dish with no recipe and
never one whose margin is below our floor. We can take a dish off the menu for good (retired), or take it back to
draft to rework it. Retired dishes can be brought back as drafts too. The recipe of a dish that is on the menu can't be
changed: take it back to draft first. A dish on the menu can't be deleted; deleting any other dish deletes its recipe
with it.

Nobody needs to sign in; it's for me and my two head chefs.

I want to find dishes by section and status, by a range of prices, and by a range of margins, with the ones below the
floor easy to pick out; and to search dishes and ingredients by a word in their name, in upper or lower case.

## The look

Build the screens with shadcn-style components (Tailwind) on the light, paper-like theme, with subtle motion.

## The judge uses

- Resources: ingredients at `/ingredients` (`name`, `unit` one of `kg`, `l`, `each`, `costPerUnit`); dishes at
  `/dishes` (`name`, `section` one of `starter`, `main`, `dessert`, `drink`, `price`, `cost`, `margin`, `lowMargin`,
  `lineCount`, `status`); recipe lines at `/dish-lines` (`dishId`, `ingredientId`, `quantity`, `lineCost`). Each has
  `id`, set by the server. Money is a JSON number of euros, like `12.5`.
- `cost`, `margin`, `lowMargin` (`true` below 65), `lineCount` and `lineCost` are set by the server. `margin` is a
  percentage like `66.67`, below `0` when a dish costs more than its price; an empty recipe costs `0`, so its
  `margin` is `100`.
- A dish's `status` is one of `draft`, `on-menu`, `retired`; the server sets it, and a `status` sent when one is made
  or changed is ignored.
- Moves are `POST /dishes/<id>/<move>`, with no body, answering the dish: `/publish`, `/retire` and `/rework`
  (back to draft).
- All three collections have `GET`, `POST`, `GET /<path>/<id>`, `PATCH` and `DELETE`. `GET /dishes/<id>/dish-lines`
  lists a dish's recipe (404 for an unknown dish).
- Filters are query parameters: `/dishes?section=`, `status`, `lowMargin`, `price.gte`, `price.lte`, `margin.gte`,
  `margin.lt`, and `q` for a word in the name; `/ingredients?unit=` and `q`; `/dish-lines?ingredientId=`. Lists are
  plain JSON arrays.
- Answers: 201 for a new row, 200 for reads, changes and moves, 204 with no body for a delete. 400 for bad input (a
  missing or wrong field, a number out of range or with too many decimals, an unknown dish or ingredient), 404 for an
  unknown id, 409 for a move or change the rules refuse (an empty recipe or a low margin on publishing, a recipe
  change while on the menu, a second line for the same ingredient), and for a name already taken, an ingredient in use
  or deleting a dish on the menu. Every error is JSON with its message under `error`.
