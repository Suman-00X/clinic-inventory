# How to use Clinic Inventory

A guide for clinic staff. For installation and hosting, see [README.md](README.md).

- [The one rule to know](#the-one-rule-to-know)
- [Signing in](#signing-in)
- [What you can do](#what-you-can-do)
- [First-time setup](#first-time-setup-admin)
- [Add expense](#add-expense)
- [Take out](#take-out)
- [Paying bills](#paying-bills)
- [Fixing a mistake](#fixing-a-mistake)
- [Dashboard](#dashboard)
- [Alerts and prices](#alerts-and-prices)
- [Finding and exporting](#finding-and-exporting)
- [Common questions](#common-questions)

## The one rule to know

**Saved transactions can't be edited or deleted, by anyone.** You always see a "Check before saving" screen, so read it before you confirm. If something is still wrong, [correct it](#fixing-a-mistake). The admin gets an alert for every correction.

In every form, a red **\*** marks what must be filled in. Every dropdown has a search box.

## Signing in

Open the website and enter the username and password your admin gave you. Then change the password: choose **Password** in the menu (behind the person icon on a phone).

- You stay signed in for 7 days. On a shared computer, choose **Sign out** when you finish.
- After 10 wrong passwords, that username is blocked for 15 minutes.
- Forgot your password? Ask the admin to set a new one.

## What you can do

The admin ticks up to five boxes for each person. The ticks decide the role, which shows in brackets beside your name.

| Tick | What it allows |
|---|---|
| **Add expense** | Add bills, see the Products and Suppliers lists, and add categories, products and suppliers |
| **Take out** | Take products out of the inventory |
| **Edit lists** | Change or delete categories, products and suppliers. Only ones never used can be deleted |
| **Alerts** | Get alerts about price changes and corrections |
| **Download CSV** | Download files that open in Excel |

| Role | Ticks |
|---|---|
| **Read only** | None |
| **Purchaser** | Add expense |
| **Staff** | Take out |
| **Storekeeper** | Add expense and Take out |
| **Manager** | Any of Edit lists, Alerts or Download CSV, but not all five boxes |
| **Admin\*** | All five, but not marked as admin |
| **Admin** | Marked as admin when added. Only an admin can mark bills as paid back, correct anyone's transactions, manage users and see the audit log |

## First-time setup (admin)

1. **Settings → Users and permissions → Add user.** Give each person their own account, then tick what they may do in their row. Ticks save at once. To add another admin, tick **This user is an admin** while adding them; their permissions can't be changed afterwards. Don't share accounts, because the history shows who did what.
2. **Settings → Organisation.** Enter your organisation's name, such as ABC Hospitals. Everyone sees it at the top of the menu.
3. **Inventory → Products.** Check the categories, and keep them few. You can add products here, or while adding a bill. For each product, set:
   - **Unit:** how you count it, such as strip, box, vial or piece. Always buy and take out in the same unit.
   - **Low-stock level:** you get an alert at or below this number. Use 0 for no alert.
   - **Expiry date is required:** tick this for medicines and vaccines.
4. **What is already on the shelf:** record it once with **Add expense**, using a supplier named "Opening stock", then mark that bill as paid back. It counts as a purchase on that date.

## Add expense

Choose **Add expense** on the Dashboard, Inventory or Transactions when a bill arrives.

1. **Who did you pay?** Choose the supplier and bill date (**Today** and **Yesterday** are one tap). If the supplier isn't listed, choose **+ Add new supplier**.
2. **What did you buy?** Tap the **category**, then the **product**; you see only products of that category.
   - For rent, electricity, repairs and similar, choose a category such as **Other expenses**. These never go on the shelf, so there is no quantity and no supplier is needed.
   - If something is missing, choose **New category** or **New product**.
   - Enter the quantity and the **total price for that item**. The app shows the price per unit, and whether it is higher or lower than last time.
   - Choose **Add another item to this bill** for more. Earlier items fold into a line; tap one to change it.
3. **Attach the bill** if you have it, as a photo or PDF up to 4 MB. It is optional. On a phone, **Take photo** opens the camera.

The total is always in view. Choose **Review and save**, read it, then **Confirm and save**.

## Take out

Choose **Take out** when something leaves the shelf. Tap the category and the product (each shows its stock), then set the quantity with **− / +**, a quick number or by typing, the date and why: **Used**, **Wastage**, or your own reason with **New reason**, such as "Donated". You see how much will be left before you save.

- Only the quantity goes down. No price is counted.
- A note and a proof are optional.
- The earliest expiry goes first, by itself. If stock from two purchases is needed, you'll see a transaction for each.
- Expired stock can't be **Used**. Take it out as **Wastage**.
- If the shelf has less than the app says, take the difference out with a reason such as "Count shortage". If it has more, look for a wrong transaction and correct it.

**Sorting and pages:** dates and number columns with small arrows can be sorted. Click the heading once for ascending (↑), again for descending (↓), and a third time to go back to the normal order. On a phone, use **Sort** above the list. Lists show 20 rows at a time, with page numbers at the bottom.

**Products** are in two tables, **Physical goods** and **Other expenses**, grouped by category.

**Chose the wrong thing?** Double-click (or double-tap) anything selected in **Add expense** or **Take out** to unselect it. For a supplier on a phone, open the list and tap the same one again.

## Paying people back

Whoever adds a bill has already paid the supplier, so the clinic owes **that person**, not the supplier.

- **Bills** shows what each person is owed. Click a person to see their bills.
- The admin chooses **Mark paid** on each bill. The payment mode, note and proof are optional.
- **Undo** takes it back if the wrong bill was marked.
- The red line on the Dashboard shows the admin the total to pay, and shows you what you are owed.

## Going back

**Back** at the top of a page returns you to where you came from, with your filters as you left them. Its label names that page.

## Fixing a mistake

Choose **Correct** at the end of the row in Transactions. Only the person who added the transaction, or an admin, can do this.

Type the **right** figures and say what was wrong. The app works out the difference and saves it under the row; the original stays as it is.

| What went wrong | What to do |
|---|---|
| Returned 5 of 50 strips | Set the quantity to 45 and the price to what you paid after the refund |
| Typed ₹5,000 instead of ₹4,500 | Set the price to 4,500 |
| Took out 10, but it was 8 | Set the quantity to 8; 2 go back into stock |
| Wrong product, supplier, expiry or date | Choose **set it to 0**, then add the right one |
| Same bill entered twice | Choose **set it to 0** on one of them |

The row shows the correction amount, such as **−₹840**. Click it to open the original, each correction and the net figure. Each correction gets a number, such as `#12.1`, and the admin sees who made it in **Alerts**.

**Good to know**
- A correction counts in **today's** reports, not in the original month, so past months never change. A day with only a correction can show a negative amount.
- A purchase can't be corrected to less than what has already been taken out. If some was taken out by mistake, correct that first.

## Dashboard

Choose **Daily**, **Monthly**, **Quarterly** or **Yearly**, and use **‹ ›** to move between periods. The year runs from April to March. Choose **Custom** to pick your own From and To dates.

| Figure | Meaning |
|---|---|
| **Amount to pay** (red) | What the admin still has to pay back. Everyone else sees **Amount owed to you**. **See details** opens the bills |
| **Total expenses** | Products bought + other expenses, paid or not |
| **Products bought** | Spent on products that go on the shelf |
| **Other expenses** | Rent, repairs and anything else that never goes on the shelf |
| **Paid back** | Money paid back to people in these dates |
| **Taken out** | How many times something left the shelf |
| **Inventory value** | What the products on the shelf today cost |

The **i** next to any figure explains it. Switch the chart between **Bars** and **Lines**. Click one colour of a bar to open only those transactions, or the space above it for all of them. On a phone, the first tap shows the numbers and the second opens them.

The small text compares with the period before. If the current period isn't over, it compares the same number of days. Custom dates are compared with the same number of days just before them.

**Spent by each person** shows how much each person spent in the chosen dates. Click a name to see what they bought.

**Check these two lists every day:** *Low stock* (time to reorder) and *Expiring within 90 days*. Take expired stock out as wastage.

## Alerts and prices

A red number on **Alerts** shows how many are new since you last looked. There are two kinds:

- **Price went up or down:** a product was bought at a different price per unit from last time. It shows both prices, the difference and the recent trend, so you can question the supplier or spot a typing mistake. Click it to open the product.
- **Corrected:** someone corrected a transaction. It shows who, how much and why. Click it to go straight to the transaction, with the sub-entry highlighted.

Your own changes are listed but never marked as new.

Click any product to see a chart of the price per unit and the quantity of every purchase, with its suppliers.

## Finding and exporting

- **Transactions:** the tabs are **Purchased**, **Expenses** and one for each take-out reason, such as **Used** and **Wastage**. Your dates and other filters stay when you change tab. If nothing matches in one tab, it tells you which others have a match. Search by number, product, supplier or note, and filter by category, product, supplier, person, photo, corrections or date. Dates here mean the date of the transaction itself.
- **Filters work together.** Once you choose one, the other dropdowns show only what fits it. **Clear filters** resets them.
- **Audit log** (admin): filter by person, action, date and words.
- **Inventory → Stock:** what is on the shelf now. Choose the date under **Next expiry** to see each purchase still on the shelf, its expiry and where it came from.
- **Names are links:** click a supplier, category, person or product to see everything about it.
- **Dates:** Transactions, Stock, Bills, Suppliers, Alerts and the Audit log have a date dropdown, with common choices and **Custom dates**. On Stock it shows how much came **In** and went **Out** in those dates. On Suppliers it shows what was bought in those dates. Stock in hand is always today's.
- **Export** on these pages downloads a CSV file that opens in Excel. You need the Download CSV tick. Exports follow the **dates** you chose, but not the other filters.

## Suggested routine

| When | Who | What |
|---|---|---|
| Daily | Purchaser | Add bills the day goods arrive |
| Daily | Staff or storekeeper | Take products out; check low stock and expiry |
| Weekly | Admin | Pay people back; look at Alerts |
| Monthly | Manager | Count the shelves and compare with Inventory |

## Common questions

**The site is slow or shows an error on the first visit.** The server may have been asleep. Wait a minute and reload.

**A product isn't in the dropdown.** It hasn't been added, it's in another category, or it's marked inactive.

**It says only some stock is available, but the shelf has more.** The rest may be expired, or received after the date you chose. 

**A staff member has left.** The admin opens **Settings → Users and permissions → Edit** and unticks **Active**. They are signed out at once, and their past transactions stay.

**We stopped using a product or supplier.** If it was never used, delete it. Otherwise edit it and untick **Active**: it leaves the dropdowns, and its history stays.
