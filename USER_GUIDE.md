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

**Saved transactions can't be edited or deleted, by anyone.** You always see a "Check before saving" screen, so read it before you confirm. If something is still wrong, [reverse it](#fixing-a-mistake). The admin gets an alert for every reversal.

In every form, a red **\*** marks what must be filled in. Every dropdown has a search box.

## Signing in

Open the website and enter the username and password your admin gave you. Then change the password: choose **Password** in the menu (behind the person icon on a phone).

- You stay signed in for 7 days. On a shared computer, choose **Sign out** when you finish.
- After 10 wrong passwords, that username is blocked for 15 minutes.
- Forgot your password? Ask the admin to set a new one.

## What you can do

The admin ticks what each person may do. With nothing ticked, you can only read.

| Tick | What it allows |
|---|---|
| **Add expense** | Add bills, and create categories, products and suppliers |
| **Take out** | Take products out of the inventory |
| **Pay bills** | Mark bills as paid |
| **View**, **Edit**, **Delete** | See, change or delete products, categories and suppliers. Only ones never used can be deleted |
| **Alerts** | Get alerts about price changes and reversals |
| **Export** | Download CSV files |
| **Admin** | Everything, including users |

A purchaser needs **Add expense**, a store user **Take out**, and a manager both. You only see the buttons and tabs you're allowed to use.

## First-time setup (admin)

1. **Settings → Users and permissions → Add user.** Give each person their own account, then tick what they may do in their row. Ticks save at once. Don't share accounts, because the history shows who did what.
2. **Inventory → Products.** Check the categories, and keep them few. You can add products here, or while adding a bill. For each product, set:
   - **Unit:** how you count it, such as strip, box, vial or piece. Always buy and take out in the same unit.
   - **Low-stock level:** you get an alert at or below this number. Use 0 for no alert.
   - **Expiry date is required:** tick this for medicines and vaccines.
3. **What is already on the shelf:** record it once with **Add expense**, using a supplier named "Opening stock", then mark that bill as paid. It counts as a purchase on that date.

## Add expense

Choose **Add expense** on the Dashboard, Inventory or Transactions when a bill arrives.

1. **Who did you pay?** Choose the supplier and bill date. If the supplier isn't listed, choose **+ Add new supplier**.
2. **What did you buy?** Choose **Product** for something that goes on the shelf, or **Other expense** for repairs, rent and bills.
   - Choose the product, and its category is filled in. If either is missing, choose **+ Add new product** or **+ Add new category**.
   - Enter the quantity and the **total price for that item**. The app shows the price per unit, and whether it is higher or lower than last time.
   - Choose **Add another item** for more items on the same bill.
3. **Attach the bill** as a photo or PDF, up to 4 MB. On a phone, **Take photo** opens the camera.

The total is always in view. Choose **Check and save**, read it, then **Confirm and save**.

## Take out

Choose **Take out** when something leaves the shelf. Choose the product, the quantity and why: **Used**, **Wastage**, or your own reason with **New reason**, such as "Donated". You see how much will be left before you save.

- Only the quantity goes down. No price is counted.
- Leave **Batch** on automatic: the earliest expiry goes first. If two batches are needed, you'll see a transaction for each.
- Expired stock can't be **Used**. Take it out as **Wastage**.
- If the shelf has less than the app says, take the difference out with a reason such as "Count shortage". If it has more, look for a wrong transaction and reverse it.

## Paying bills

Every bill starts as unpaid in **Bills**. Unpaid bills also show at the top of the Dashboard: all of them for whoever pays, and your own if you add expenses. When it's paid, choose **Mark as paid**, and enter the date. The payment mode, note and proof are optional. **Undo** makes it unpaid again if you marked the wrong one.

## Fixing a mistake

Open the transaction and choose **Reverse**. You need the same permission as for making it. **Reverse all of it** fills in everything; or enter only the quantity or amount to take back. Always give a reason.

| What went wrong | What to do |
|---|---|
| Returned 5 of 50 strips | Reverse quantity 5 and the refund amount |
| Typed ₹5,000 instead of ₹4,500 | Reverse amount 500 only |
| An amount was too low, or a delivery charge was missed | Reverse all of it and add it again, or add the missing charge as an **Other expense** |
| Took out 10, but it was 8 | Reverse quantity 2, which goes back into stock |
| Wrong product, supplier, batch, expiry or date | Reverse all of it, then add the right one |
| Same bill entered twice | Reverse one of them in full |

The original stays, crossed out, with the reversal under it and the net figure. Each reversal gets a number, such as `#12.1`. The admin sees who made it in **Alerts**.

**Good to know**
- A reversal counts in **today's** reports, not in the original month, so past months never change. A day with only a reversal can show a negative amount.
- You can't reverse more of a purchase than is left in stock. If some was taken out by mistake, reverse that first.

## Dashboard

Choose **Daily**, **Monthly**, **Quarterly** or **Yearly**, and use **‹ ›** to move between periods. The year runs from April to March. Choose **Custom** to pick your own From and To dates.

| Figure | Meaning |
|---|---|
| **Total expenses** | Everything on bills: products bought + other expenses |
| **Products bought** | What was spent on products that go on the shelf |
| **Other expenses** | Rent, repairs and anything else that never goes on the shelf |
| **Bills paid** | Money paid in these dates, by the date each bill was marked as paid |
| **Times taken out** | How many times something left the shelf |
| **Inventory value** | What the products on the shelf today cost you |
| **Unpaid bills** | What is still to be paid today |
| **Low stock** | Products to reorder today |

The **i** next to any figure explains it. Switch the chart between **Bars** and **Lines**. Click one colour of a bar to open only those transactions, or the space above it for all of them. On a phone, the first tap shows the numbers and the second opens them.

The small text compares with the period before. If the current period isn't over, it compares the same number of days. Custom dates are compared with the same number of days just before them.

**Check these two lists every day:** *Low stock* (time to reorder) and *Expiring within 90 days*. Take expired batches out as wastage.

## Alerts and prices

A red number on **Alerts** shows how many are new since you last looked. There are two kinds:

- **Price went up or down:** a product was bought at a different price per unit from last time. It shows both prices, the difference and the recent trend, so you can question the supplier or spot a typing mistake. Click it to open the product.
- **Reversed:** someone reversed a transaction. It shows who, how much and why. Click it to go straight to the transaction, with the reversal highlighted.

Your own changes are listed but never marked as new.

Click any product to see a chart of the price per unit and the quantity of every purchase, with its suppliers.

## Finding and exporting

- **Transactions:** search by number, product, supplier, batch or note, and filter by type, category, product, supplier or date. Dates here mean the date of the transaction itself.
- **Inventory → Stock:** what is on the shelf now. Choose **Batches** to see each batch, its expiry and where it came from.
- **Names are links:** click a supplier, category, person or product to see everything about it.
- **Dates:** Transactions, Stock, Bills, Suppliers, Alerts and the Audit log have a date dropdown, with common choices and **Custom dates**. On Stock it shows how much came **In** and went **Out** in those dates. On Suppliers it shows what was purchased and paid in those dates. Stock in hand and dues are always today's.
- **Export** on these pages downloads a CSV file that opens in Excel. You need the Export permission. Exports follow the **dates** you chose, but not the other filters.

## Suggested routine

| When | Who | What |
|---|---|---|
| Daily | Purchaser | Add bills the day goods arrive |
| Daily | User or manager | Take products out; check low stock and expiry |
| Weekly | Admin | Mark bills as paid; look at Alerts |
| Monthly | Manager | Count the shelves and compare with Inventory |

## Common questions

**The site is slow or shows an error on the first visit.** The server may have been asleep. Wait a minute and reload.

**A product isn't in the dropdown.** It hasn't been added, another category is selected, or it's marked inactive.

**It says only some stock is available, but the shelf has more.** The rest may be expired, or received after the date you chose. 

**It asks for a bill photo.** That category requires proof. The admin can change this in Inventory → Products.

**A staff member has left.** The admin opens **Settings → Users and permissions → Edit** and unticks **Active**. They are signed out at once, and their past transactions stay.

**We stopped using a product or supplier.** If it was never used, delete it. Otherwise edit it and untick **Active**: it leaves the dropdowns, and its history stays.
