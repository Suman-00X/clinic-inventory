# How to use Clinic Inventory

A guide for clinic staff. For installation and hosting, see [README.md](README.md).

- [The one rule to know](#the-one-rule-to-know)
- [Signing in](#signing-in)
- [What each role can do](#what-each-role-can-do)
- [First-time setup](#first-time-setup-admin)
- [Everyday entries](#everyday-entries)
- [Fixing a mistake](#fixing-a-mistake)
- [Dashboard](#dashboard)
- [Finding and exporting](#finding-and-exporting)
- [Common questions](#common-questions)

## The one rule to know

**Saved entries can't be edited or deleted, by anyone.** Every entry shows a "Check before saving" screen, so read it before you confirm. If something is still wrong, [add a reversal or correction](#fixing-a-mistake). This keeps a full history of what happened.

## Signing in

Open the website and enter the username and password your admin gave you. Then change the password: choose **Password** in the menu (at the top on a phone).

- You stay signed in for 7 days. On a shared computer, choose **Sign out** when you finish.
- After 10 wrong passwords, that username is blocked for 15 minutes.
- Forgot your password? Ask the admin to set a new one.

## What each role can do

| Role | Can add |
|---|---|
| **Admin** | Everything, plus users, categories and the audit log |
| **Procurement in-charge** | Purchases, materials, suppliers |
| **Manager** | Opening stock, stock issue, wastage, stock count, materials |
| **Accountant** | Expenses, supplier payments, suppliers |
| **User (read only)** | Nothing; can only view |

Everyone can see the dashboard, entries, stock and suppliers. You only see buttons for things your role allows.

## First-time setup (admin)

Do these in order:

1. **Settings → Categories.** Check the list and add any you need. Tick **Proof is required** where a bill must be attached.
2. **Settings → Users.** Add each person with their own role. Don't share accounts, because the history shows who did what. Consider a second admin in case one is locked out.
3. **Suppliers → Add supplier.**
4. **Stock → Add material.** For each one, set:
   - **Unit:** how you count it, such as strip, box, vial or piece. Use the same unit when buying and issuing.
   - **Low-stock level:** you get an alert at or below this number. Use 0 for no alert.
   - **Expiry date is required:** tick this for medicines, vaccines and anything else that expires.
5. **New entry → Opening stock.** Enter what is on the shelf today, with the total value, batch number and expiry. This isn't counted as spending.

## Everyday entries

Choose **New entry**, then the type. Fill in the form, choose **Review**, check it, then **Confirm and save**.

### Purchase
Use this when goods arrive with a bill.
1. Choose the date and supplier, and enter the bill number.
2. For each item, choose the category and material, then enter the quantity, **total amount for that item** (not the price per piece), batch number and expiry.
3. Choose **+ Add item** for more items on the same bill.
4. Attach the bill as a photo or PDF, up to 4 MB. On a phone, **Take photo** opens the camera.

A purchase adds to stock and to what you owe the supplier. Paying the supplier is a separate entry.

### Issue stock
Use this when material is given out for use, for example to OPD, a ward or the lab.

Leave **Batch** on automatic: the earliest-expiring batch goes first. If more than one batch is needed, you'll see one entry for each. Expired stock can't be issued.

### Wastage
Use this for expired, broken or spoiled stock. Choose the exact batch and give a reason.

### Stock count
Use this when the shelf doesn't match the app. Choose the batch and enter **what you actually counted**. The app records only the difference.

### Expense
Use this for rent, electricity, salaries, repairs and similar costs. If you choose **Others**, add a note saying what it was.

### Supplier payment
Use this when you pay a supplier. The amount due is shown next to the amount box. You can also start from **Suppliers → Pay**. Part payments are fine, and paying extra shows as an **Advance**.

## Fixing a mistake

Open the entry and choose **Add reversal / correction**. You need the same permission as for making that kind of entry.

- **Reversal (−)** reduces the entry: goods returned, a refund, or a figure that was too high.
- **Correction (+)** adds to the entry: something missed, or a figure that was too low.

Enter the quantity, the amount, or both, and always give a reason. For issues, wastage and counts, you only enter the quantity; the app works out the cost.

| What went wrong | What to do |
|---|---|
| Returned 5 of 50 strips | Reversal: quantity 5 and the refund amount |
| Typed ₹5,000 instead of ₹4,500 | Reversal: amount 500, quantity 0 |
| Delivery charge missed | Correction: amount only |
| Issued 10 but only 8 were used | Reversal on the issue: quantity 2, which goes back into stock |
| Wrong material, supplier, batch, expiry or date | Reverse the full quantity and amount, then make a new entry |
| Same bill entered twice | Reverse one of them in full |

The entry then shows the net figure, the original crossed out, and an **adjustments** button that opens the history. Each change gets a number, such as `#12.1`.

**Good to know**
- A reversal counts in **today's** reports, not in the original month, so past months never change. A day with only a reversal can show a negative amount.
- You can't reverse more of a purchase than is left in stock. If some was issued by mistake, reverse that issue first.

## Dashboard

Choose **Daily**, **Monthly**, **Quarterly** or **Yearly**, and use **‹ ›** to move between periods. The year runs from April to March. Choose **Custom** to pick your own From and To dates.

| Figure | Meaning |
|---|---|
| **Total spend** | Purchases + expenses |
| **Purchases** | Materials bought for stock, such as medicines and gloves, whether paid yet or not |
| **Expenses** | Running costs that don't go into stock, such as rent, electricity, salaries and repairs |
| **Paid to suppliers** | Money paid for those bills; not added to total spend, so nothing counts twice |
| **Material used** | Cost of stock issued |
| **Stock value today** | Cost of everything in stock now |
| **Supplier dues today** | What you still owe |

The small text compares with the period before. If the current period isn't over, it compares the same number of days. Custom dates are compared with the same number of days just before them.

**Check these two lists every day:** *Low stock* (time to reorder) and *Expiring within 90 days*. Record expired batches as wastage.

## Finding and exporting

- **Entries:** search by entry number, material, supplier, batch or note, and filter by type, category or date. Dates here mean the date of the entry itself. Open an entry to see its proof.
- **Stock:** choose **Batches** to see each batch, its expiry and where it came from.
- **Suppliers:** choose a name to see all their bills and payments.
- **Dates:** Entries, Stock, Suppliers and the Audit log have a date dropdown, with common choices and **Custom dates**. On Stock it shows how much came **In** and went **Out** in those dates. On Suppliers it shows what was purchased and paid in those dates. Stock in hand and dues are always today's.
- **Export (CSV)** on these pages downloads a file that opens in Excel. It's available to the Admin, Manager and Accountant. Exports follow the **dates** you chose, but not the other filters.

## Suggested routine

| When | Who | What |
|---|---|---|
| Daily | Procurement | Enter bills the day goods arrive |
| Daily | Manager | Record stock issued; check low stock and expiry |
| Daily | Accountant | Enter expenses and supplier payments |
| Monthly | Manager | Count the shelves and record differences |
| Monthly | Accountant | Check supplier dues against statements; export the month |

## Common questions

**The site is slow or shows an error on the first visit.** The server may have been asleep. Wait a minute and reload.

**A material isn't in the dropdown.** It hasn't been added, another category is selected, or it's marked inactive.

**It says only some stock is available, but the shelf has more.** The rest may be expired, or received after the date you chose. If the app is wrong, do a stock count.

**It asks for a bill photo.** That category requires proof. The admin can change this in Settings.

**A staff member has left.** The admin opens **Settings → Users → Edit** and unticks **Active**. They are signed out at once, and their past entries stay.

**We stopped using a material or supplier.** Edit it and untick **Active**. It leaves the purchase dropdowns, and its history stays.
