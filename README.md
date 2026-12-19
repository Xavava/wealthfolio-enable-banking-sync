# Enable Banking Sync for Wealthfolio

**English** · [Español](README.es.md)

A [Wealthfolio](https://wealthfolio.app) add-on that imports the transactions of your bank
accounts **with one click** (Santander, BBVA, CaixaBank, ING, Sabadell, Bankinter, Openbank… and
more than 2,000 European banks) through [Enable Banking](https://enablebanking.com), a regulated
bank aggregator (PSD2).

> **Scope.** This add-on is made for and tested with Spanish banks (BBVA and Banco de Sabadell). It
> may work with others, but there are no plans to adapt it to each country or bank. Bug reports are
> useful. If you need an adaptation, you can make your own copy (fork): the MIT license allows it.

- **Read-only** access: you authorize access on your bank's website; the add-on never sees your
  bank credentials.
- **No duplicates**: every transaction carries a stable identifier (`sourceRecordId`) and
  Wealthfolio skips the ones already imported. Press the button as often as you like.
- **No lost transactions**: pending transactions and those Wealthfolio rejects are checked again
  on every sync until they get in.
- **No overlap with your CSV imports**: on the first sync of each account you choose the date to
  import from, and the balance check warns you if something does not match. The add-on does not
  read the transactions you already have in Wealthfolio.
- **Internal transfers**: money you move between two of your synced accounts is recorded as a
  transfer (`TRANSFER_OUT` / `TRANSFER_IN`), not as spending and income.
- **Balance check**: compares the balance the bank reports with Wealthfolio's.
- Your data only travels between your computer and `api.enablebanking.com`. When you sync, the add-on
  also sends it the name of your browser or app and your language, to tell the bank that you are
  there (see *Limitations*).

Requires **Wealthfolio 3.14.0 or later**, the first one that keeps the bank's text in a field of its
own (*Description*), apart from your notes. On 3.13.1, use version 1.15.0 of the add-on.

Tested with **BBVA** and **Banco de Sabadell** (Spain).

**Language**: the interface follows Wealthfolio's language. It is available in English and
Spanish; any other language shows English.

## 1. Create your Enable Banking application (once)

Enable Banking is free for personal use with your own accounts ("restricted" mode). Everyone
must create **their own** application: its terms do not allow giving access to others.

1. Create an account at [enablebanking.com](https://enablebanking.com) and open the control
   panel → **Applications** → **Register new application**.
2. Choose the **Production** environment, give it a name and add a **redirect URL**, for example
   `https://localhost/callback`. No server needs to exist there: you will only copy the address
   the bank sends you back to.
3. Generate the key in the browser. A file `xxxxxxxx-xxxx-….pem` is downloaded: the file name is
   the **application ID** and its content is the **private key**. Keep it safe and **never share
   it**.
4. In the new application, press **Link accounts** and authorize, at each bank, **every account**
   you want to sync. The application becomes "Active (restricted)": it can only read the accounts
   you link. If you later add another bank or account, link it here too before connecting it in
   the add-on; otherwise the bank will not share any account.

## 2. Install the add-on

Download `wealthfolio-enable-banking-sync-addon-1.18.0.zip` from the *Releases* page. In
Wealthfolio, go to **Settings → Add-ons**, press **Install from file** and select the zip.

> **Important:** in the permissions dialog, under **Network hosts**, tick
> `api.enablebanking.com` before pressing **Approve & install**. The box comes unticked, also
> when you **update** the add-on, and without it the add-on has no internet access.

The permissions it asks for:

| Permission | What for |
| --- | --- |
| Accounts (`getAll`) | List your Wealthfolio accounts to pair them with the bank's |
| Activities (`checkImport`, `import`, `update`, `search`) | Validate and import transactions, and put the shop's, payer's or payee's name in the description of a transaction it imported without it. `update` is only used for that, and `search` only to read that transaction first and not overwrite what you changed, to tell which of the transactions waiting for the name are transfers now and to suggest the start date of an account not synced yet. The `search` permission allows reading the transactions of all your accounts; the add-on only uses it on the account of those transactions, or on the one you choose as the target, from the newest back as far as it needs, and sends that data nowhere. It cannot delete transactions |
| Portfolio (`getLatestValuations`) | Read each account's balance in Wealthfolio to compare it with the bank's |
| Secrets | Store the private key and the short-lived access token encrypted |
| Network (`api.enablebanking.com`) | Talk to Enable Banking |
| Events (`onUpdateComplete`) | Refresh the balance comparison when Wealthfolio finishes recalculating |

**Bank sync** appears in the sidebar.

If you installed or updated without ticking the box, the add-on tells you at the top when you open
it. To fix it: **Settings → Add-ons**, hover over *Enable Banking Sync for
Wealthfolio*, click the **eye** icon ("View permissions"), tick `api.enablebanking.com` under
**Network hosts** and click **Save**.

## 3. Set up and connect your banks

1. **Enable Banking application**: paste the application ID and load the `.pem`. Press *Save and
   check*. The key is stored in the system's credential store.
2. **Connect a bank**: choose country and bank and press *Generate authorization link*.
   - Copy the link and open it in your browser (add-ons cannot open the browser).
   - Authorize at your bank. It takes you to `https://localhost/callback?…&code=…`, a page that
     does not load. This is normal.
   - Copy that full URL from the address bar, paste it in the add-on and press *Complete
     connection*.
3. **Connected banks**: choose which Wealthfolio account each bank account goes into. Create a
   *Cash* (or *Credit Card*) account in Wealthfolio for each bank account first. Also choose the
   date to import from the first time: there is no default and, until you choose it, that
   account is not synced (see below).
4. Press **Sync now**. The *Sync* card lists every synced account with what happened to it: how
   many transactions were downloaded, how many were new and how many were already there, its
   warnings, the history the bank gave and the balance check. *Connected banks* is only for
   setting things up.

Every card folds from its title to take less room, and the add-on remembers how you left it. A
folded card opens by itself when it needs you (an error, a balance that does not match, a consent
about to expire, a start date to choose), and *Sync* always opens when you sync.

When the consent expires (usually after 90 to 180 days, depending on the bank), press **Renew**
on that bank and authorize again. Account pairings and history are kept.

If two people each have their own login at the same bank, connect both: each one is saved
separately, with the end of the IBAN of one of its accounts to tell them apart. An account that is in
both (a joint account) syncs through only one of them. If you log in as the other person when
renewing, the connection you were going to renew stays as it was.

If the list of banks of a country does not load, you can type the bank's name by hand, as it appears
at <https://enablebanking.com/open-banking-apis>.

Notices shown only once (for example, a name that did not arrive within 14 days) stay in *Sync* until
you close them.

## How transactions are converted

| Bank transaction | Wealthfolio activity |
| --- | --- |
| Debit (`DBIT`) | `WITHDRAWAL` |
| Credit (`CRDT`) | `DEPOSIT` |
| Credit whose description contains "interest" or "intereses" (optional) | `INTEREST` |
| Debit/credit to another of your synced accounts (same IBAN) | `TRANSFER_OUT` / `TRANSFER_IN` (internal) |
| Debit in one account and a credit of the same amount in another of yours, without IBAN (optional) | `TRANSFER_OUT` / `TRANSFER_IN` (internal), see below |
| Pending transaction (`PDNG`) | Not imported until the bank books it |
| Transaction booked without the shop's, payer's or payee's name ("PAGO CON TARJETA EN …", a payroll read the same day) | Imported at once with the bank's description; if the name arrives within 14 days, it is put in front in the description |

The bank's text goes in the activity's **Description**: the counterparty and the remittance
(`MERCADONA · COMPRA TARJ. 1234`). The **note** is left empty, for you: the add-on never writes in
it. Categorization rules and the search look at the description too. The bank's details (reference,
booking and value dates, transaction code and, with the banks that send them, the date of the
operation, the balance after it and the reference number) are kept in the activity's metadata.
Wealthfolio has nowhere to show them.

Each activity carries the booking date and, with banks that put it in the transaction's
reference, the time too. Wealthfolio shows it in your time zone and orders each day's
transactions by it. If that time is on another day (a Saturday purchase booked on Monday), the
transaction comes in without a time, on the booking date. Enable Banking gives no time and no bank
documents it, so it is only read in the formats checked so far:

| Bank | Where the time is | What time it is |
| --- | --- | --- |
| BBVA | Digits 19 to 30 of the reference (`YYMMDDhhmmss`, UTC) | For card payments, when you paid; for receipts and transfers, when the bank processed them |
| Banco de Sabadell | Start of the reference (`YYYYMMDDhhmmss`, Spanish time) | The transaction's: on a transfer from BBVA, the same as at BBVA |

With other banks, or if a bank changes its format, transactions come in without a time.

The day that counts is the Spanish one. Between 00:00 and 02:00 the UTC time Wealthfolio stores is
still the previous day, but Wealthfolio shows the transaction on its day. The add-on sends the date
with Spain's offset so that both sides of a transfer carry the same day, which is how Wealthfolio
links them when importing. The moment the bank gives
is always kept in the activity's metadata (`referenceMoment`, UTC), also when it is on another day
and the transaction comes in without a time. Wealthfolio has nowhere to show it.

Every sync reads again the 7 days before the last one, to pick up transactions the bank books
late. Those already imported are skipped automatically.

Some banks book a transaction before they send the other party's name: BBVA first sends "PAGO
CON TARJETA EN SUPERMERCADOS" and adds the shop's name days later (it has taken up to 12), and a
payroll read the same day comes without the payer and with a cut description. Such transactions
are imported at once with the bank's description, so the balance matches the bank's. If a sync in
the next 14 days receives the name, the add-on rewrites the description with what the bank sends then,
like the rest (`MERCADONA · PAGO CON TARJETA EN …`); after that it leaves it as it is and the
report says so. Transfers between your accounts wait too: one read minutes after it was made can
come without the name. Some never get it (such as round-ups), and are reported when the 14 days are
over. The report counts transfers apart from the rest, by their type in Wealthfolio at that moment:
one you turn into a transfer counts as such. The add-on keeps a short list of these transactions
for those 14 days and reads their dates again. It only changes the description of the transactions
it imported itself, and first reads them as they are in Wealthfolio. If you edit the description of
one in those days, it leaves it as it is and the report says so; if you change its type or date, or
write a note, it keeps them and puts the name in the description if that is still the bank's. The
same goes if you turn it into a transfer: the link and the other side stay as they are.

Transactions imported by version 1.15.0 or earlier have the bank's text in the note. Wealthfolio
3.14.0 copied it to the description, and the add-on leaves them as they are. Only when the name
arrives for one of them does it remove that copy from the note, so that the old text does not stay
there.

If a transaction was left **pending** or **rejected by Wealthfolio**, the next sync starts at its
date, even if older, until it gets in. After 89 days it is no longer retried (banks rarely give
more history) and the report warns about it.

### Transfers without IBAN

Credit card repayments, prepaid card top-ups and transfers between accounts do not always carry
the other account's IBAN. They are recorded as an internal transfer when, in the same sync,
there is a debit in one account and a credit **of the same amount and currency** in another of
your synced accounts, **at most 3 days** apart, and also:

- one of the two accounts is a *Credit Card* account in Wealthfolio, or
- the description says "traspaso", "recarga", "liquidación tarjeta", "pago tarjeta"… (Spanish
  bank wording).

A plain "transfer" does not count, because it may as well be a payment to someone else. If a
transaction could be paired with more than one, it is left alone. Wealthfolio links both sides by
itself when they have the same date; otherwise they show up in the Health Center to be linked
with one click. Turn it off with the checkbox in the *Sync* card.

## If you already imported transactions from a CSV

Wealthfolio only recognizes that a bank transaction is already there if **all** its data match,
comment included, and CSV comments almost never match the bank's. So, on the first sync of each
account:

- Look up in Wealthfolio the date of the last transaction in that account and set *Import from*
  to the **next day**. If the account is empty, the date you want history from.
- Until you choose the date, that account is not synced (status *Check date*).
- If you get it wrong and something is duplicated, the Wealthfolio balance will not match the
  bank's and you will see it in the *Sync* card.
- Conversely, a transaction the bank booked on the last day of the CSV after you downloaded it
  will be in neither: the balance reveals that too.

To help, the add-on looks in that Wealthfolio account for the last transaction it did not import
itself and suggests the day after; you confirm the date. It suggests nothing if the account is empty,
if that transaction is from today or later, or if you added it after the add-on's own, because
starting there could skip some. This only affects the first sync (or changing the target account). Afterwards, every transaction is recognized by its
identifier (`sourceRecordId`), also if you reinstall the add-on.

If you keep importing from CSV an account the bank does not share (for example, a prepaid card),
do it in a Wealthfolio account other than those the add-on syncs.

## Balance check

The first sync of the day reads each account's balance, after downloading the transactions,
preferring the booked balance. Later syncs do not ask for it again, because of the PSD2 request
limit. The *Sync* card shows the bank's balance next to Wealthfolio's and whether they **match**.
A difference usually means missing history before the start date, pending or rejected
transactions, or that Wealthfolio has not finished recalculating. For credit cards the bank may
report the debt as positive; this shows as "matches (the bank shows it with the opposite sign)".

If a later sync imports transactions into an account, its bank balance no longer includes them.
The difference is still shown, explained as "The bank balance is older than the latest imported
transactions", and **Update balances** appears next to *Sync now*: it reads the balance again for
those accounts only, one request per account. If you do not press it, the balance is read on the
next day's first sync.

The balance compared is the **booked** one, not the *available* balance your bank's app shows:
the difference between them is holds (card payments not settled yet).

## How much history the bank gives

Enable Banking does not publish how much history each bank gives (you can check it in its control
panel, under *Data Insights*). Usually the bank gives long history only for **about an hour after
you authorize** and, afterwards, only the **last 90 days**. For example, BBVA gave almost three
years right after authorizing.

When asked for a range it does not keep, BBVA does not return an error: it returns an **empty**
list. So:

- The first sync of each account, and any sync that starts more than 90 days ago, asks Enable
  Banking for the **longest** history the bank keeps from your start date (`strategy=longest`).
  That way whatever exists gets in, instead of nothing.
- The *Sync* card says, for each account, from which date the bank gave transactions and from when
  you asked.
- If the bank returns no transactions at all, the account is **not** marked as synced (status
  *Check date*): the next sync tries again from the same date.
- To get more than 90 days: connect or renew the bank and sync **right away**.

Later syncs ask for the exact range (the last few days), which does not use extra calls to the
bank.

## Limitations

- **Requests per day**: under PSD2, some banks limit requests made without the user present to
  about 4 a day per account. Under the *Sync* title you can see how many times the add-on has
  read transactions today ("Bank reads today: 3 of 4"), for the account with the most. If you see
  a rate-limit error, wait until midnight (that is how BBVA and Sabadell work). Balance reads are
  not part of that count. As it is you who asks for them, the add-on tells the bank that you are
  there, with the name of your browser or app and your language: according to Enable Banking, such
  requests do not use up the limit. It only does so if the bank requires nothing else, such as your IP
  address, which the add-on neither knows nor asks anyone for. *Connected banks* says which is the
  case for each bank.
- **History**: many banks only give 90 days of transactions, except right after authorizing (see
  *How much history the bank gives*).
- Categories are not imported: use Wealthfolio's spending categorization rules.
- The balance is only compared, never imported or corrected.
- Not every bank gives access to cards (credit or prepaid) through PSD2; you will find out when
  you connect the bank.
- You have to copy and paste the URL the bank sends you back to, because add-ons run in a sandbox
  without access to the browser.

## Security

- Your private key (`.pem`) and application ID are yours: do not publish them, send them to
  anyone or paste them in issues. Whoever has the key can read the linked accounts while the
  consent lasts.
- If you report a bug, remove IBANs, names and transactions from logs and screenshots.

## Development

You need Node.js 24 and pnpm 10 (`corepack enable`).

```bash
pnpm install
pnpm test          # unit and end-to-end tests against a simulated API
pnpm type-check
pnpm dev:server    # with Wealthfolio in add-on development mode
pnpm bundle        # builds dist/wealthfolio-enable-banking-sync-addon-<version>.zip
```

Structure:

- `src/lib/jwt.ts`: RS256 signing of the Enable Banking JWT with WebCrypto (PKCS#8 and PKCS#1
  keys).
- `src/lib/enable-banking-client.ts`: API client. Wealthfolio's network broker does not allow the
  `Authorization` header, so the JWT is stored as a secret (`api-jwt`) and sent with
  `auth.secretKey`.
- `src/lib/connect.ts`: bank authorization (`/auth` → `/sessions`) and renewal.
- `src/lib/state.ts`: what is saved, and how what a sync writes is put together with what changed meanwhile.
- `src/lib/presence.ts`: what the bank is told about whoever syncs, so as not to use up its limit.
- `src/lib/stored-activities.ts`: reading activities already stored in Wealthfolio.
- `src/lib/mapping.ts`: conversion of transactions to `ActivityImport`.
- `src/lib/sync.ts`: download, `checkImport`, `import` and `update` (description of transactions booked without a name), holding back pending and rejected
  transactions.
- `src/lib/transfers.ts`: pairing of transfers without IBAN.
- `src/lib/balance.ts`: choosing and comparing the balance.
- `src/lib/messages.ts`: translatable messages for code outside React.
- `src/i18n`: interface texts. `es.ts` is the original; `en.ts` must have the same keys
  (checked by `test/i18n.test.ts`).
- `scripts/package.mjs`: builds the ZIP without needing `zip` (works on Windows).
- `src/components`, `src/pages`: interface.

## License and notices

[MIT](LICENSE).

This add-on is independent: it is not made, reviewed or endorsed by Wealthfolio or Enable
Banking. Wealthfolio is a trademark of Teymz Inc. Enable Banking and the bank names belong to
their respective owners.
