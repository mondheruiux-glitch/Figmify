/** A complete case study of the seeded test site (`seed-run.ts`), with invented content for tests only. */
export const sampleCaseStudy = (screen: (path: string) => string) => ({
  version: 1,
  platform: 'website',
  context: 'concept',
  title: 'Making a lamp shop easier to choose from',
  lead: 'A shop for people who furnish a first home, so they can compare lamps without opening ten tabs.',
  prototype: 'https://prototype.test/',
  hero: { screen: screen('/') },
  facts: {
    role: 'Product designer',
    team: 'Solo',
    timeline: '2 March to 27 March 2026',
    status: 'Working prototype',
    notReal: 'Payments and accounts are simulated.',
    made: 'Figma for the design, Claude Code for the build',
  },
  summary: {
    problem: 'Prices were only shown after signing in.',
    changed: 'Prices come first, and one list replaces three menus.',
    improved: 'Steps to see a price: 4 → 1',
    toProve: 'Whether visitors compare more lamps.',
  },
  overview: {
    text: 'Lamps is a small web shop. It sells about forty lamps and answers questions by email.',
    brief: 'Make the shop look modern.',
    did: ['Audit', 'Research', 'Information architecture', 'Interface design', 'Prototype'],
  },
  problem: {
    text: 'Visitors could not see what a lamp costs.',
    findings: [
      { title: 'Prices behind a login', text: 'On 2 March, all 40 product pages hid the price.' },
      { title: 'Three menus', text: 'The same six links appeared in three places.' },
      { title: 'Small text', text: 'Measurements were set at 11 px.' },
    ],
    picture: { screen: screen('/pricing'), caption: 'The price page' },
    turn: { from: 'make it look modern.', to: 'make every price easy to find' },
  },
  goals: {
    items: [
      { title: 'Show the price first.', text: 'Every lamp shows its price without a login.' },
      { title: 'One menu.', text: 'Each link appears once.' },
    ],
    stayed: 'The logo, the product photos and the shop software.',
  },
  process: {
    text: 'I worked alone. Claude Code built the pages; I decided the structure and the design.',
    steps: [
      { title: 'Audit', text: 'I walked through the shop at two sizes.' },
      { title: 'Define', text: 'I wrote two goals.' },
      { title: 'Design', text: 'I drew the list and the price page.' },
      { title: 'Review', text: 'I dropped the lamp quiz.' },
      { title: 'Verify', text: 'I counted the steps again.' },
    ],
    timeline: [
      { task: 'Audit', start: '2026-03-02', end: '2026-03-06' },
      { task: 'Design', start: '2026-03-07', end: '2026-03-20' },
      { task: 'Build', start: '2026-03-16', end: '2026-03-27' },
    ],
  },
  research: {
    intro: 'Published studies helped me check the direction. They are other people’s research.',
    figures: [
      {
        value: '48%',
        text: 'leave when extra costs appear late',
        publisher: 'Example Institute',
        year: '2025',
        url: 'https://study.test/',
      },
      { value: '3 of 5', text: 'compare on a phone', publisher: 'Example Lab', year: '2024' },
    ],
    changed: 'The price moved to the top of every page.',
  },
  review: {
    columns: ['What the visitor meets', 'Shop A', 'Shop B', 'New design'],
    rows: [
      ['Price without login', 'Yes', 'Yes', 'Yes'],
      ['Compare', 'No', 'Not checked', 'Yes'],
    ],
    checked: 'Checked on 5 March 2026 by opening each shop.',
  },
  users: [
    {
      name: 'Noor',
      role: 'Furnishes a first flat',
      basedOn: 'assumptions',
      context: 'Looks on a phone in the evening.',
      needs: 'To see price and size at once.',
      worries: 'Paying more than expected.',
      design: 'Shows the full price first.',
    },
  ],
  journey: {
    stages: ['Find', 'Compare', 'Buy'],
    rows: [
      { label: 'User does', cells: ['Opens the shop', 'Opens two lamps', 'Signs in'] },
      { label: 'New design', cells: ['One list', 'Prices side by side', 'Buys without an account'] },
    ],
    note: 'The steps were observed. The feelings are my reading.',
  },
  structure: { idea: 'Everything in the shop answers one question: which lamp, for how much?' },
  flow: { task: 'Find a lamp and see its price.', flow: 'f1' },
  ideas: [
    {
      title: 'Compare',
      first: 'A page to compare.',
      problem: 'Nobody would find it.',
      kept: 'Prices in the list.',
    },
    { title: 'Menu', first: 'Three menus.', problem: 'The same links.', kept: 'One menu.' },
  ],
  decisions: [
    {
      title: 'Show the price before asking anything',
      goal: 'Show the price first',
      tension: 'The shop wants accounts. A visitor wants a price.',
      before: 'The price page asked for a login.',
      after: 'Prices are open to everyone.',
      tradeoff: 'Fewer accounts, so fewer newsletters.',
      old: { slot: 'The old price page' },
      new: { screen: screen('/pricing'), caption: 'Prices without a login' },
    },
    {
      title: 'Use one list for every lamp',
      tension: 'Rooms help some visitors, one list helps all.',
      options: 'A page for each room, or one list.',
      choice: 'One list.',
      tradeoff: 'The list is long.',
    },
  ],
  dropped: {
    title: 'I dropped the lamp quiz',
    tried: 'Five questions that end in one lamp.',
    failed: 'It hid the other 39 lamps.',
    replaced: 'Filters on the list, which take more room.',
  },
  screens: [
    { screen: screen('/'), caption: 'Home: the whole list' },
    { screen: screen('/login'), caption: 'Sign in, now only for orders' },
  ],
  states: [
    {
      title: 'No results',
      trigger: 'A filter fits nothing.',
      sees: 'Which filter to remove.',
      next: 'One button clears it.',
    },
  ],
  style: { principle: 'One accent colour, only on what can be pressed.' },
  accessibility: {
    checks: [{ title: 'Contrast', text: 'Measured for text and buttons.' }],
    notTested: 'Screen readers.',
  },
  results: {
    measured: 'Counted on 27 March 2026 at 1440 px.',
    notKnown: 'No visitor data yet: the design has not launched.',
    figures: [{ before: '4', after: '1', text: 'steps to see a price' }],
    rows: [{ where: 'Show the price first', old: 'After login', new: 'On every page' }],
    worse: 'The list takes longer to scroll.',
  },
  next: {
    tests: [
      { test: 'Usability', people: 'Five people, three tasks', passes: 'At least four finish without help' },
    ],
    launch: '[NEEDED: payment provider]',
  },
  takeaways: [
    { title: 'A login is a question', text: 'Asking it before the price cost the shop its visitors.' },
  ],
  closing: {
    task: 'Try to find the cheapest desk lamp.',
    links: [{ label: 'All work', url: 'https://portfolio.test/' }],
  },
  sources: ['Product photos belong to the shop.'],
});
