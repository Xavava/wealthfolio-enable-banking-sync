import type { Translations } from './es';

/**
 * English translation of `es.ts`. Wealthfolio shows it for every language the
 * add-on does not translate, so it must stay complete.
 */
export const en: Translations = {
  page: {
    heading: 'Bank sync',
    text: 'Import the transactions of your bank accounts with one click through Enable Banking (PSD2).',
    noInternetTitle: '"Network hosts" is not ticked',
  },
  common: {
    copy: 'Copy',
    copied: 'Copied',
    copyManual: 'Could not copy automatically: click the field and press Ctrl+C (⌘+C on Mac).',
    cancel: 'Cancel',
  },
  settings: {
    title: 'Enable Banking application',
    configured: 'Configured',
    description:
      'Create an application in the Enable Banking control panel ({{environment}} environment), link every account you want to sync with "Link accounts", and enter its ID and the private key you downloaded here.',
    appIdLabel: 'Application ID:',
    checking: 'Checking credentials…',
    unknownEnvironment: 'unknown environment',
    inactive: 'inactive',
    validateFailed: 'The application could not be validated',
    noRedirectTitle: 'No redirect URL',
    noRedirect:
      'Add a redirect URL to the application in the Enable Banking control panel (for example https://localhost/callback) to be able to authorize banks.',
    change: 'Change credentials',
    deleteKey: 'Delete private key',
    appIdField: 'Application ID',
    appIdHint: 'It is the name of the .pem file without the extension.',
    keyField: 'Private key (.pem)',
    keyHintSaved: 'A key is already saved. Leave this empty to keep it.',
    keyHintNew: "It is stored encrypted in the system's credential store and never leaves your computer.",
    needAppId: 'Enter the application ID.',
    needKey: 'Add the private key (.pem).',
    save: 'Save and check',
    connectedToast: 'Connected to Enable Banking: {{name}}',
  },
  connect: {
    titleNew: 'Connect a bank',
    titleRenew: 'Renew {{bank}}',
    description:
      "Authorize read-only access to your accounts on your bank's website (PSD2). Access expires at the end of the consent period and will have to be renewed.",
    country: 'Country',
    search: 'Search bank',
    searchPlaceholder: 'Santander, BBVA, ING…',
    bank: 'Bank',
    loadingBanks: 'Loading banks…',
    consentDays: 'Consent duration (days)',
    consentMax: 'Maximum for this bank: {{n}} days.',
    redirect: 'Redirect URL',
    redirectHint: 'It must be registered in your Enable Banking application.',
    generate: 'Generate authorization link',
    listFailed:
      "The list of banks of this country could not be loaded. If you are online, it may be too long for Wealthfolio. Type the bank's name as it appears at enablebanking.com/open-banking-apis, with the same capital letters.",
    bankByHand: 'Exact name of the bank',
    step1: 'Copy this link and open it in your browser to authorize {{bank}}:',
    step2:
      "When you finish, the bank will take you to {{url}}. It is normal for that page not to load: copy the full URL from the address bar (it contains {{code}}).",
    step3: 'Paste it here:',
    complete: 'Complete connection',
    connectedToast: '{{bank}}: {{n}} account(s) connected',
    otherLoginToast:
      'Connected {{bank}}, but its accounts are not those of the connection you were renewing, which stays as it was.',
  },
  connections: {
    title: 'Connected banks',
    description:
      'Choose which Wealthfolio account each bank account goes into. Accounts set to "{{none}}" are ignored.',
    noAccounts:
      'You have no Wealthfolio accounts in transactions mode. Create a cash (or credit card) account in Wealthfolio and come back here.',
    confirmDisconnect: 'Disconnect? What has already been imported is kept.',
    yesDisconnect: 'Yes, disconnect',
    renew: 'Renew',
    disconnect: 'Disconnect',
    disconnectedToast: '{{bank}} disconnected',
    consentExpired: 'Consent expired',
    expiresIn: 'Expires in {{n}} day(s)',
    validUntil: 'Valid until {{date}}',
    typeCash: 'cash',
    typeCard: 'credit card',
    typeSecurities: 'securities',
    typeCrypto: 'crypto',
    startDateLabel: 'Import transactions from',
    invalidDate: 'Invalid date: it must be after {{min}} and not in the future.',
    targetLabel: 'Wealthfolio account for {{account}}',
    noSync: 'Do not sync',
    currencyMismatch: 'The bank account is in {{bankCurrency}} and the Wealthfolio account in {{wealthfolioCurrency}}.',
    syncedBy: 'This account already syncs through the connection {{bank}}.',
    limited:
      'This bank lets transactions be read about {{max}} times a day. Not to count yours it requires {{data}}, which the add-on does not send.',
    notLimited:
      'When you sync, the add-on tells the bank that you are there, so as not to use up its {{max}} reads a day.',
    ipAddress: 'your IP address',
    duplicateTarget: 'Another bank account also syncs into this Wealthfolio account.',
    retryFrom: 'Checked again from {{date}}',
    importFrom: 'Import from',
    importsFrom: 'Imports from {{date}}',
    chooseStart:
      'Choose the day after the last transaction you already have in this Wealthfolio account (for example, from a CSV) so it is not duplicated. If the account is empty, the date you want history from.',
    suggestedStart:
      'The last transaction in this account that this add-on did not import is from {{last}}. Start the day after so it is not duplicated.',
    useSuggestedStart: 'Use {{date}}',
    historyHint:
      'Many banks only give {{days}} days of history, except in the hour after you authorize: sync right after connecting or renewing the bank.',
    historyGiven: 'History the bank gave: from {{earliest}}.',
    historyNone: 'The bank returned no transactions since {{requested}}.',
    balanceBank: 'Bank:',
    balanceWealthfolio: 'Wealthfolio:',
    balanceMatch: 'Matches',
    balanceMatchInverted: 'Matches (the bank shows it with the opposite sign)',
    balanceMismatch: 'Difference: {{difference}}',
    balanceOutdated: 'The bank balance is older than the latest imported transactions.',
    balanceMismatchHelp:
      'There may be transactions duplicated with a CSV (overlapping start date), missing history before the start date, pending or rejected transactions, or Wealthfolio may not have finished recalculating.',
    balanceAvailableOnly: 'The bank only gives the available balance, which may include credit or holds.',
    balanceCurrencies: 'Different currencies: not compared.',
    collapsedSummary: '{{banks}} bank(s) · {{accounts}} synced account(s)',
  },
  syncCard: {
    title: 'Sync',
    syncNow: 'Sync now',
    syncing: 'Syncing…',
    refreshBalances: 'Update balances',
    refreshingBalances: 'Updating balances…',
    preparing: 'Preparing…',
    noMapped: 'Connect a bank and assign at least one of its accounts to a Wealthfolio account to be able to sync.',
    failedTitle: 'Sync failed',
    lastSync: 'Last sync: {{when}}',
    lastGoodSync: 'Last successful sync: {{when}}',
    collapsedSummary: 'Last: {{when}} · {{n}} new',
    toCheck: '{{n}} account(s) to check',
    readsToday: 'Bank reads today: {{n}} of {{max}}',
    readsPresent: 'Bank reads today: {{n}} · with you there, they do not use up the limit of {{max}}',
    readsExhausted: '{{banks}} will not give more transactions until midnight',
    noticesTitle: 'Notices ({{n}})',
    closeNotice: 'Close notice',
    closeNotices: 'Close all',
    notSyncedYet: 'Not synced yet.',
    needsStartDate: 'Choose the date to import from in "Connected banks".',
    newCount: '{{n}} new',
    duplicateCount: '{{n}} already imported',
    transferCount: '{{n}} transfer(s) between your accounts',
    errorCount: '{{n}} with errors',
    columnAccount: 'Account',
    columnFrom: 'From',
    columnFetched: 'Downloaded',
    columnNew: 'New',
    columnExisting: 'Already there',
    columnStatus: 'Status',
    statusOk: 'OK',
    statusReconnect: 'Renew',
    statusBlocked: 'Check date',
    statusError: 'Error',
    invalidSummary: '{{n}} transaction(s) Wealthfolio did not accept',
    toastIssues: 'Sync finished with issues: {{n}} new transaction(s)',
    toastImported: '{{n}} new transaction(s) imported',
    toastImportedAndNotes: '{{n}} new transaction(s) imported and {{notes}} description(s) updated with the name',
    toastNotes: 'No new transactions. {{notes}} description(s) updated with the name',
    toastUpToDate: 'All up to date: no new transactions',
    toastBalancesUpdated: '{{n}} balance(s) updated',
    toastBalanceFailed: 'Could not read the balance of {{account}}: {{detail}}',
    optionInterest: 'Record incoming payments whose description contains "interest" (or "intereses") as Interest',
    optionTransfers:
      'Record a debit and a credit of the same amount between two of your synced accounts (up to 3 days apart) as a transfer when one of them is a credit card account or the description says "traspaso", "recarga" or "pago tarjeta" (Spanish bank wording)',
  },
  sync: {
    consentExpired: 'The bank consent has expired. Press "Renew" to authorize it again.',
    chooseStartDate:
      'Choose in "Connected banks" the date to import this account from: the day after the last transaction you already have in that Wealthfolio account (for example, from a CSV).',
    invalidStartDate:
      'The start date ({{startDate}}) is not valid: it must be after {{minDate}} and not in the future. Fix it in "Connected banks".',
    futureStart: 'The start date is after today: there is nothing to import yet.',
    skippedNetwork: 'Not checked, because it would not have got through either (see the first account with an error).',
    progressDownload: 'Downloading transactions of {{bank}} · {{account}} from {{fromDate}}…',
    progressValidate: 'Validating {{n}} transaction(s) with Wealthfolio…',
    progressImport: 'Importing {{n}} new transaction(s)…',
    noMovements: 'The bank returned no transactions since {{fromDate}}.',
    noMovementsFirstSync:
      'The bank returned no transactions since {{fromDate}}. The account is not marked as synced. If you expected transactions, the bank does not keep that much history or the hour after authorizing has passed: renew the consent and sync right away, or choose a more recent date. If the account had no transactions in that period, this is normal.',
    historyPartial:
      'The bank gave transactions from {{earliestDate}} (you asked from {{fromDate}}). If there were transactions in between, the bank does not keep more history: check it against the balance.',
    historyFull: 'The bank gave all the history requested, from {{earliestDate}}.',
    balanceFailed: 'Could not read the bank balance: {{detail}}',
    balanceMissing: 'The bank gave no balance.',
    invalidRow: 'Invalid row',
    validateFailed: 'Wealthfolio could not validate the transactions: {{detail}}',
    importRejected: 'Wealthfolio rejected the import.',
    importRejectedDetail: 'Wealthfolio rejected the import: {{detail}}',
    importFailed: 'Import error: {{detail}}',
    heldTooOld:
      'There are pending or rejected transactions from {{holdDate}} that will not be checked again (more than {{days}} days). Review them manually.',
    pendingNote: '{{n}} pending transaction(s): they will be imported when the bank books them.',
    notesWaitingNote:
      "{{n}} transaction(s) still without the shop's, payer's or payee's name: if the bank sends it within {{days}} days of their date, it will be put in front in the description.",
    notesWaitingBothNote:
      "{{n}} transaction(s) and {{transfers}} transfer(s) still without the shop's, payer's or payee's name: if the bank sends it within {{days}} days of their date, it will be put in front in the description.",
    notesWaitingTransfersNote:
      '{{n}} transfer(s) between your accounts still without the name: if the bank sends it within {{days}} days of their date, it will be put in front in the description.',
    notesWrittenNote: '{{n}} description(s) updated with the name in front.',
    notesKeptNote:
      'The bank has sent the name of {{n}} transaction(s), but you changed them in Wealthfolio and their description is left as it is: {{list}}.',
    notesWithoutNameNote:
      "{{n}} transaction(s) stay without the shop's, payer's or payee's name, because the bank did not send it within {{days}} days: {{list}}.",
    notesWithoutNameTransfersNote:
      '{{n}} transfer(s) between your accounts stay without the name, because the bank did not send it within {{days}} days: {{list}}.',
    noteUpdateFailed:
      'Could not write the description of the transaction of {{paymentDate}} ({{amount}}): {{detail}}. It will be retried.',
    notesGivenUpNote:
      'Could not put the name in the description of {{n}} transaction(s) and gave up: {{list}}. Write it by hand if you want it.',
    rejectedNote: '{{n}} transaction(s) rejected by Wealthfolio: they will be retried on the next sync.',
    ownTransfersNote: '{{n}} transaction(s) recorded as transfers between your accounts.',
    transferFrom: 'Transfer from',
    transferTo: 'Transfer to',
  },
  errors: {
    unknown: 'Unknown error',
    networkBlocked:
      'Wealthfolio does not let the add-on connect to the internet. This happens every time it is installed or updated: go to Settings → Add-ons, hover over {{addon}}, click the eye icon ("View permissions"), tick api.enablebanking.com under "Network hosts" and click Save.',
    // Only for reports saved by 1.16.0 or earlier.
    networkBlockedDetail:
      'Wealthfolio did not let the request to api.enablebanking.com out. Check that it is ticked under "Network hosts" (Settings → Add-ons → {{addon}}) and that you have an internet connection. (Detail: {{detail}})',
    connectionFailed:
      'Could not connect to Enable Banking. Check your internet connection and try again. (Detail: {{detail}})',
    apiSessionEnded:
      "This bank's consent is no longer valid: it has expired, or was closed or revoked. Press \"Renew\" in \"Connected banks\" to authorize it again. (Detail: {{detail}})",
    apiUnauthorized:
      'Enable Banking did not accept the credentials. Check the application ID and the private key; if they are correct, the bank consent may have expired. (Detail: {{detail}})',
    apiRateLimited:
      'The bank limits the number of daily requests (PSD2 allows about 4 automatic requests a day per account). Try again later. (Detail: {{detail}})',
    apiBankFailed:
      'The bank did not answer or refused the request. This is usually temporary: try again later. If it goes on for days, renew its consent in "Connected banks". (Detail: {{detail}})',
    apiUnavailable: 'Enable Banking is not available right now. Try again later. (Detail: {{detail}})',
    apiRejected: 'Enable Banking refused the request: {{detail}}',
    missingAppId: 'The Enable Banking application ID is missing.',
    missingKey: 'No private key is saved. Set up Enable Banking first.',
    tooManyPages: 'Too many pages of transactions (more than {{max}}). Narrow the date range.',
    bankError: 'The bank returned an error: {{detail}}. Generate the link again.',
    missingCode: 'The "code" parameter is not in what you pasted. Paste the full URL.',
    stateMismatch: 'This URL does not belong to the last link generated. Generate a new one and authorize again.',
    noAccounts:
      'The bank did not share any account. In restricted mode, first link every account you want to use in the Enable Banking control panel ("Link accounts").',
    pemFormat: 'The private key is not in PEM format. It must start with "-----BEGIN PRIVATE KEY-----".',
    pemEncrypted: 'The private key is password-protected. Use the unencrypted key (.pem).',
    keyType: 'Unsupported key type: "{{label}}". An RSA private key was expected.',
    noWebCrypto: 'WebCrypto is not available in this environment; the token cannot be signed.',
    keyUnreadable: "The private key could not be read. Check that it is your application's RSA key.",
  },
};
