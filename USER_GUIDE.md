# How to use Clinic Inventory

A guide for clinic staff. For installation and hosting, see [README.md](README.md).

- [The one rule to know](#the-one-rule-to-know)
- [Signing in](#signing-in)
- [What you can do](#what-you-can-do)
- [First-time setup](#first-time-setup-admin)
- [Adding a product](#adding-a-product)
- [Using a product](#using-a-product)
- [Paying bills](#paying-bills)
- [Fixing a mistake](#fixing-a-mistake)
- [Dashboard](#dashboard)
- [Prices and alerts](#prices-and-alerts)
- [Finding and exporting](#finding-and-exporting)
- [Common questions](#common-questions)

## The one rule to know

**Saved entries can't be edited or deleted, by anyone.** Every entry shows a "Check before saving" screen, so read it before you confirm. If something is still wrong, [add a reversal or correction](#fixing-a-mistake). This keeps a full history of what happened.

## Signing in

Open the website and enter the username and password your admin gave you. Then change the password: choose **Password** in the menu (at the top on a phone).

- You stay signed in for 7 days. On a shared computer, choose **Sign out** when you finish.
- After 10 wrong passwords, that username is blocked for 15 minutes.
- Forgot your password? Ask the admin to set a new one.

## What you can do

The admin ticks what each person may do. With nothing ticked, you can only read.

| Kind of user | Ticks |
|---|---|
| **Read only** | None |
| **Purchaser** | Add |
| **User** | Use |
| **Manager** | Add and Use |
| **Admin** | Admin (everything) |

The admin can also tick **Pay bills**, **Lists** (the Products and Suppliers tabs), **Price alerts** and **Export** for anyone. You only see buttons and tabs you're allowed to use. On a phone, some tabs are under **More**.

## First-time setup (admin)

1. **Settings → Users → Add user.** Give each person their own account and tick what they may do. Don't share accounts, because the history shows who did what.
2. **Products.** Check the categories. You can add products here, or while adding a bill. For each product, set:
   - **Unit:** how you count it, such as strip, box, vial or piece. Always buy and use in the same unit.
   - **Low-stock level:** you get an alert at or below this number. Use 0 for no alert.
   - **Expiry date is required:** tick this for medicines and vaccines.
3. **What is already on the shelf:** record it once with **Add product**, using a supplier named "Opening stock", then mark that bill as paid. It counts as a purchase on that date.

## Adding a product

Choose **Add product** when a bill arrives.

1. Choose the date and supplier. If the supplier isn't listed, choose **+ Add new supplier**.
2. Choose the category and product. If either is missing, choose **+ Add new category** or **+ Add new product**; it's selected for you when you save it.
3. Enter the quantity and the **total price for that item**. The app shows the price per unit, and whether it is higher or lower than last time.
4. Choose **+ Add another item** for more items on the same bill.
5. Attach the bill as a photo or PDF, up to 4 MB. On a phone, **Take photo** opens the camera.
6. Choose **Review**, check it, then **Confirm and save**.

**Repairs, rent and other costs** are added the same way. Choose a category under *Other costs, not in the inventory*, and enter what it was for. When you add a new category like this, untick **Keep its products in the inventory**.

## Using a product

Choose **Use product** when something leaves the shelf. Choose the product, the quantity and what happened to it: **Used**, **Wastage**, or your own reason with **+ Add new reason**, such as "Donated".

- Only the quantity goes down. No price is counted.
- Leave **Batch** on automatic: the earliest expiry goes first. If two batches are needed, you'll see an entry for each.
- Expired stock can't be **Used**. Record it as **Wastage**.
- If the shelf has less than the app says, take the difference out with a reason such as "Count shortage". If it has more, look for a wrong "use" entry and reverse it.

## Paying bills

Every bill starts as unpaid in **Bills**. When it's paid, choose **Mark as paid**, and enter the date. The payment mode, note and proof are optional. **Undo** makes it unpaid again if you marked the wrong one.

## Fixing a mistake

Open the entry and choose **Add reversal / correction**. You need the same permission as for making that kind of entry.

- **Reversal (−)** reduces the entry: goods returned, a refund, or a figure that was too high.
- **Correction (+)** adds to the entry: something missed, or a figure that was too low.

Enter the quantity, the amount, or both, and always give a reason. For products used, you only enter the quantity.

| What went wrong | What to do |
|---|---|
| Returned 5 of 50 strips | Reversal: quantity 5 and the refund amount |
| Typed ₹5,000 instead of ₹4,500 | Reversal: amount 500, quantity 0 |
| Delivery charge missed | Correction: amount only |
| Recorded 10 used, but it was 8 | Reversal on that entry: quantity 2, which goes back into stock |
| Wrong product, supplier, batch, expiry or date | Reverse the full quantity and amount, then make a new entry |
| Same bill entered twice | Reverse one of them in full |

The entry then shows the net figure, the original crossed out, and an **adjustments** button that opens the history. Each change gets a number, such as `#12.1`.

**Good to know**
- A reversal counts in **today's** reports, not in the original month, so past months never change. A day with only a reversal can show a negative amount.
- You can't reverse more of a purchase than is left in stock. If some was recorded as used by mistake, reverse that first.

## Dashboard

Choose **Daily**, **Monthly**, **Quarterly** or **Yearly**, and use **‹ ›** to move between periods. The year runs from April to March. Choose **Custom** to pick your own From and To dates.

| Figure | Meaning |
|---|---|
| **Total purchased** | Everything on bills: inventory products + other costs |
| **Inventory products** | What was spent on products that go on the shelf |
| **Other costs** | Rent, repairs and anything else not kept in the inventory |
| **Bills paid** | Bills marked as paid in these dates |
| **Times products were used** | How many times something was taken out |
| **Inventory value today** | What the products on the shelf cost you |
| **Unpaid bills today** | What is still to be paid |

Switch the chart between **Bars** and **Lines**. Click a bar, a figure or any name to see the entries behind it. On a phone, the first tap shows the numbers and the second opens them.

The small text compares with the period before. If the current period isn't over, it compares the same number of days. Custom dates are compared with the same number of days just before them.

**Check these two lists every day:** *Low stock* (time to reorder) and *Expiring within 90 days*. Record expired batches as wastage.

## Prices and alerts

Click any product to see a chart of the price per unit and the quantity of every purchase, with its suppliers.

**Price alerts** lists each time a product was bought for more or less than the time before, so you can question a supplier or spot a typing mistake.

## Finding and exporting

- **Entries:** search by number, product, supplier, batch or note, and filter by what happened, category or date. Dates here mean the date of the entry itself.
- **Inventory:** what is on the shelf now. Choose **Batches** to see each batch, its expiry and where it came from.
- **Names are links:** click a supplier, category, person or product to see everything about it.
- **Dates:** Entries, Inventory, Bills, Suppliers, Price alerts and the Audit log have a date dropdown, with common choices and **Custom dates**. On Inventory it shows how much came **In** and went **Out** in those dates. On Suppliers it shows what was purchased and paid in those dates. Stock in hand and dues are always today's.
- **Export (CSV)** on these pages downloads a file that opens in Excel. You need the Export permission. Exports follow the **dates** you chose, but not the other filters.

## Suggested routine

| When | Who | What |
|---|---|---|
| Daily | Purchaser | Add bills the day goods arrive |
| Daily | User or manager | Record products used; check low stock and expiry |
| Weekly | Admin | Mark bills as paid; look at Price alerts |
| Monthly | Manager | Count the shelves and compare with Inventory |

## Common questions

**The site is slow or shows an error on the first visit.** The server may have been asleep. Wait a minute and reload.

**A product isn't in the dropdown.** It hasn't been added, another category is selected, or it's marked inactive.

**It says only some stock is available, but the shelf has more.** The rest may be expired, or received after the date you chose. 

**It asks for a bill photo.** That category requires proof. The admin can change this in Products.

**A staff member has left.** The admin opens **Settings → Users → Edit** and unticks **Active**. They are signed out at once, and their past entries stay.

**We stopped using a product or supplier.** Edit it and untick **Active**. It leaves the dropdowns, and its history stays.
