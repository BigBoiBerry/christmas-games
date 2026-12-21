// Announcer / TV caption line banks. Original, family-friendly, short captions.
// Placeholders: {name} and {place}. Use pickLine() to avoid immediate repeats per category.
//
// Sound only (no TTS here): the TV shows these captions and may pair them with sfx/music.

export type AnnouncerRoundId = 'snowball-slope' | 'workshop-rush' | 'thin-ice' | 'present-panic' | 'troll-bowling' | 'goat-stampede' | 'star-on-top' | 'lighthouse-skerries' | 'blindleia';
export type AnnouncerAwardId = 'most-tumbles' | 'speed-demon' | 'snow-angel' | 'team-player';

export const ANNOUNCER_ROUND_IDS: readonly AnnouncerRoundId[] = [
  'snowball-slope',
  'workshop-rush',
  'thin-ice',
  'present-panic',
  'troll-bowling',
  'goat-stampede',
  'star-on-top',
  'lighthouse-skerries',
  'blindleia',
] as const;

export const ANNOUNCER_AWARD_IDS: readonly AnnouncerAwardId[] = ['most-tumbles', 'speed-demon', 'snow-angel', 'team-player'] as const;

export type RoundIntroCategory = `round-intro-${AnnouncerRoundId}`;
export type AwardCategory = `award-${AnnouncerAwardId}`;

export type AnnouncerCategory =
  | 'lobby-waiting'
  | 'player-joined'
  | RoundIntroCategory
  | 'countdown'
  | 'first-finisher'
  | 'middle-finisher'
  | 'last-finisher'
  | 'fell-off'
  | 'respawn'
  | 'tumble'
  | 'eliminated'
  | 'time-running-out'
  | 'round-over'
  | 'standings-leader'
  | 'standings-comeback'
  | 'final-round-hype'
  | 'podium-winner'
  | AwardCategory;

export interface AnnouncerVars {
  /** Player display name for {name}. Fallback: "Friend". */
  name?: string;
  /** Placement label for {place}, e.g. "1st place". Fallback: "the podium". */
  place?: string;
}

export type Rng = () => number;

export const ANNOUNCER_CATEGORIES: readonly AnnouncerCategory[] = [
  'lobby-waiting',
  'player-joined',
  ...ANNOUNCER_ROUND_IDS.map((id) => `round-intro-${id}` as RoundIntroCategory),
  'countdown',
  'first-finisher',
  'middle-finisher',
  'last-finisher',
  'fell-off',
  'respawn',
  'tumble',
  'eliminated',
  'time-running-out',
  'round-over',
  'standings-leader',
  'standings-comeback',
  'final-round-hype',
  'podium-winner',
  ...ANNOUNCER_AWARD_IDS.map((id) => `award-${id}` as AwardCategory),
];

export const ANNOUNCER_LINES: Record<AnnouncerCategory, readonly string[]> = {
  'lobby-waiting': [
    'Warm up those thumbs — the sleigh leaves soon!',
    'Grab a phone, scan the code, and join the chaos.',
    'Hot cocoa is virtual. The bragging rights are real.',
    'Elves are standing by. Players, please assemble!',
    'Pick a team name your relatives will regret.',
    'Stretch those thumbs — festive mayhem incoming.',
    'The snow is fake. The tumbles are very real.',
    'Somewhere, a reindeer is checking the clock.',
    'Scan the QR code — the fun starts on the TV!',
    'Lobby full of legends. Zero excuses.',
    'Sleigh bells load in 3... 2... whenever you are ready.',
    'The TV is ready. Is your game face on?',
  ],
  'player-joined': [
    'Welcome to the party, {name}!',
    'Make some noise for {name}!',
    '{name} has entered the snowy fray!',
    'Look out, everyone — {name} is here!',
    '{name} joined! Hide the cookies.',
    'Fresh contender alert: {name}!',
    'The sleigh just got roomier for {name}!',
    '{name} is in! Somebody warn the obstacles.',
    'Everyone wave to {name}!',
    'Buckle up, {name} — it is about to get festive!',
    '{name} arrives! Candy-cane sponsorships pending.',
  ],
  'round-intro-snowball-slope': [
    'AVALANCHE! Run down the mountain before the snow swallows you!',
    'The mountain is coming for you. Run, jump, dive — do not look back!',
    'Fall behind and the avalanche eats you. Simple as that.',
    'Snowballs ahead, avalanche behind. Choose your panic wisely.',
    'Downhill, full speed, zero dignity. The snow wall is hungry!',
    'Last one to escape the avalanche becomes a very cold snowman.',
    'Keep up with the pack — the snow will not wait for stragglers!',
    'Dodge the snowballs, mind the ice, outrun the mountain. Go, go, go!',
  ],
  'round-intro-workshop-rush': [
    'Welcome to the toy factory! Mind the presses, trains and conveyor belts.',
    'Conveyor belts, stamping presses and rogue toy trains. Clock in and dash!',
    'Hop the rollers, dodge the presses, and outrun the toy trains!',
    'The workshop is running at full speed — and so should you!',
    'Elves on strike, toys on the loose. Race through the workshop!',
    'Stamp! Roll! Wrap! Repeat — preferably without getting flattened.',
    'Follow the wrapping paper, avoid the machinery, and find the finish!',
    'Toys are flying, presses are stamping, and the finish line is waiting.',
    'It is official: the workshop has gone bananas. Watch those presses!',
  ],
  'round-intro-thin-ice': [
    'Every step cracks the ice. Be the last one still dry!',
    'Tiptoe, dash and pray the ice holds. Last player standing wins!',
    'The lake is frozen — barely. Do not be the one who finds out.',
    'Step lightly! Every tile you touch is plotting against you.',
    'Survive the cracking ice! Last one on their feet takes it all.',
    'The ice cracks, the tiles sink, and the drama is guaranteed.',
    'Keep moving, keep hoping, and definitely do not trust that tile.',
    'One wrong step and it is a very cold swim. Outlast everyone!',
    'Freeze tag, but the ground is the villain. Last one standing wins!',
  ],
  'round-intro-present-panic': [
    'Grab the falling presents, sprint to your sack, and tackle the thieves!',
    'Presents are raining from the sleigh! Carry, pass and steal your way to victory.',
    'Team up, hoard those gifts, and tackle anyone looking too smug.',
    'Catch the presents before they land, then run them home to your sack!',
    'Two teams, one sleigh full of loot, zero rules against a cheeky tackle.',
    'Grab, dash, dunk! And if a rival has a present — take it!',
    'The sleigh is dropping gifts everywhere. Get them into your team sack!',
    'Work together, tackle together, and keep your eyes on the sky!',
    'Presents incoming! Fill your sack — politely, if you must.',
  ],
  'round-intro-star-on-top': [
    'The final! Climb the giant rotating tree and grab the star for the crown!',
    'One tree. One star. One crown. Climb like your cookies depend on it!',
    'The tree is turning, the star is shining, and the crown is nearly yours!',
    'Up the rotating tree you go — first to the star takes the crown!',
    'This is it! Climb high, grab the star, and become Christmas royalty!',
    'Watch your step on the spinning tree. The star is waiting at the top!',
    'Final round! Outclimb everyone and snatch that star for the win!',
    'The star on top is calling. Answer it faster than everyone else!',
    'Crown time! Climb the great tree, grab the star, and strike a pose.',
  ],
  'round-intro-lighthouse-skerries': [
    'Out by Homborsund fyr! Watch the keeper\u2019s light — only that skerry stays dry!',
    'The lighthouse beam picks one skerry. Everything else goes under. Swim? No thanks!',
    'Follow the light, find the colour, get on the right rock before the sea does!',
    'Homborsund fyr is signalling. Read the flag, then run like the tide is coming!',
    'One beam, one safe skerry. Be on it — and maybe nudge a cousin off it.',
  ],
  'round-intro-blindleia': [
    'The final! Somewhere in the Blindleia fog there is a safe path. Find it!',
    'Step carefully: real stones light up, fake ones send you for a winter swim!',
    'Blindleia — the hidden way home. Watch where others fall and learn fast!',
    'Only one route crosses the fog. First to the far shore takes the crown!',
    'Brave the blind channel! Every splash shows the others where NOT to step.',
  ],
  'round-intro-troll-bowling': [
    'A friendly troll is bowling on the dock. Do not be a skittle!',
    'Giant snowballs and cheese wheels incoming! Dodge, duck, stay dry!',
    'The troll winds up, the dock rumbles — do you feel lucky?',
    'Dodge the troll\\u2019s rolls and push your rivals into the harbour instead!',
    'Stay on the planks! The harbour is cold and the troll shows no mercy.',
    'Heavy rolling things versus wobbly players. Good luck out there!',
    'The troll thinks you are pins. Politely disagree and stay standing!',
    'Watch the wheels, mind the edge, and let the harbour take the others.',
    'Last player left on the dock wins. The troll is rooting for chaos.',
  ],
  'round-intro-goat-stampede': [
    'The straw goats are coming! Respect the goats, dodge the goats!',
    'Hear those bells? That is your warning to MOVE!',
    'Whole herds of goats, one hilltop farm, zero room for error!',
    'Dodge the stampeding goats or get bundled off the hillside!',
    'The goats have practised this all year. Do not let them win!',
    'Bells first, hooves second. You will want to be somewhere else!',
    'Stay clear of the goat highway if you like standing upright!',
    'Outrun the herd, outlast your rivals, and mind the cliff edge!',
    'The goats come in waves. So does the laughter. Survive both!',
  ],
  countdown: [
    'On your marks... get set... festive!',
    'Thumbs ready, feet twitchy. Here we go!',
    'No pressure. Just the whole family watching.',
    '3... 2... 1... make good choices!',
    'One small jump for you, one giant tumble for later.',
    'Eyes on the prize, hands on the gamepad.',
    'Deep breath. Then mayhem.',
    'The elves have placed their bets. Go!',
    'May your thumbs be quick and your landings soft.',
    'Ready, set, sleigh!',
  ],
  'first-finisher': [
    '{name} storms home for {place}!',
    'First over the line: {name} takes {place}!',
    '{name} claims {place} in style!',
    'Make way — {name} snatches {place}!',
    '{name} flies across the finish for {place}!',
    'Unstoppable! {name} grabs {place}!',
    '{name} crosses first and takes {place}. Bravo!',
    'What a run! {name} lands {place}!',
    'Lightning on ice! {name} seizes {place}!',
  ],
  'middle-finisher': [
    '{name} crosses the line in {place}!',
    '{name} slides into {place}. Solid work!',
    'Here comes {name} for {place}!',
    '{name} takes {place} with the crowd on their feet!',
    'Nice hustle! {name} finishes in {place}!',
    '{name} claims {place} — every point counts!',
    'Look at that form! {name} lands {place}!',
    '{name} wraps up {place}. Who is hungry?',
    '{name} crosses in {place}. The comeback starts now!',
  ],
  'last-finisher': [
    '{name} arrives in {place} — style points for persistence!',
    'Last but never least: {name} takes {place}!',
    '{name} brings up the rear in {place}. Somebody hold the door!',
    '{name} finishes in {place} — the snacks are still warm!',
    'A heroic crawl! {name} crosses in {place}!',
    '{name} claims {place} and our eternal respect!',
    'Fashionably late: {name} crosses in {place}!',
    '{name} makes it home in {place}. That is what counts!',
    '{name} takes {place} — the crowd goes wild anyway!',
  ],
  'fell-off': [
    'Whoops! {name} has left the course — briefly!',
    'And {name} is off to check the snow up close!',
    '{name} takes the scenic route... via the bottom!',
    'Slippery when icy! {name} goes for a slide!',
    'Gravity: 1. {name}: 0.',
    '{name} found the quick way down. Back up you go!',
    'Hold on, {name}! That was not a shortcut!',
    'Into the great white below goes {name}!',
    'Another one bites the snow! {name}, everyone!',
  ],
  respawn: [
    'And {name} is back on their feet!',
    'Never fear — {name} returns to the fray!',
    '{name} bounces back, frosty but focused!',
    'Like a boomerang, {name} is back!',
    '{name} respawns! The comeback is officially on.',
    'Shake it off, {name} — you are back in business!',
    'Back from the snowy abyss: {name}!',
    '{name} returns! Hope springs eternal.',
    'Dust off the snow, {name}. The rivalry resumes!',
  ],
  tumble: [
    '{name} takes a tumble! Wobble, wobble, oof.',
    'Timber! {name} goes end over end!',
    '{name} is doing snow angels at high speed!',
    'Spin cycle! {name} takes a classic tumble.',
    'Oops-a-daisy! {name} hits the deck.',
    '{name} tumbles! Somewhere, a snowman is laughing.',
    'Cartwheel, cartwheel, plop — classic {name}!',
    '{name} kisses the snow. No kisses back.',
    'Down goes {name}! Up next: dramatic recovery.',
  ],
  eliminated: [
    '{name} is out! Thanks for the memories.',
    'And {name} takes an early bath. Cold, is it not?',
    '{name} is eliminated! The ice claims another victim.',
    'So long, {name}! The crowd salutes your bravery.',
    '{name} bows out. Spectating is a noble sport.',
    'Eliminated! {name} joins the very chilly cheer squad.',
    '{name} is done — but what a splash!',
    'That is all for {name}! Grab a cocoa and enjoy the show.',
    '{name} exits stage left... straight into the lake.',
  ],
  'time-running-out': [
    'Ten seconds! Time to panic — gracefully.',
    'Clock is ticking! Somebody make a move!',
    'Seconds left! This is not a drill!',
    'Hurry, hurry! The finish line is right there!',
    'Tick, tock! Points are slipping away!',
    'Time check: not much left! Go, go, go!',
    'The clock is melting! Finish strong!',
    'Final seconds! Give it everything you have got!',
    'Nearly out of time! Someone be a hero!',
    'Last chance, speedsters! The clock is not your friend.',
  ],
  'round-over': [
    'That is a wrap! What a round!',
    'Round over! Catch your breath and check the scores.',
    'Time is up! High-fives and snowballs all round.',
    'And that is the round! Somebody hand out the cocoa.',
    'All over! The scoreboard is about to get spicy.',
    'Round complete! Let us see who is smiling now.',
    'That is the bell! Great hustle, everyone.',
    'Game over for this round — the standings await!',
    'What a finish! Let us see those points.',
  ],
  'standings-leader': [
    '{name} leads the pack! The crown is in sight.',
    'Top of the tree: {name}!',
    '{name} holds the lead — for now!',
    'Front-runner alert: {name} is number one!',
    '{name} sits pretty at the top of the standings!',
    'Everyone is chasing {name}!',
    '{name} is leading the festive charge!',
    'Golden bells for {name}, our current leader!',
    'Can anyone catch {name}? The chase is on!',
  ],
  'standings-comeback': [
    '{name} is charging back into contention!',
    'Look out — {name} is on a comeback!',
    '{name} climbs the standings like a runaway sleigh!',
    'From the back to the pack: {name} is coming!',
    'Do not count out {name} just yet!',
    '{name} is closing the gap — someone stop them!',
    'The comeback kid: {name} is on the move!',
    'Watch your backs! {name} is surging up the table!',
    '{name} is back in the hunt. Things just got interesting!',
  ],
  'final-round-hype': [
    'It all comes down to this! The final round starts now!',
    'One round left — time to make history!',
    'This is the big one! Give it everything you have got!',
    'Final round! The crown is within reach!',
    'Everything to play for! Let us see who wants it most!',
    'Lights, sleigh bells, action — it is the grand finale!',
    'This is your moment! Grab it with both mittens!',
    'The final showdown! No regrets, only glory!',
    'Last round, maximum chaos. Let us go!',
  ],
  'podium-winner': [
    'Crowned champion of Christmas: {name}!',
    'All hail {name}, the star on top of the tree!',
    'What a performance! {name} takes the crown!',
    'The winner, the legend, the cocoa-drinker: {name}!',
    'Raise the crown high for {name}!',
    '{name} is the champion! Somebody start the sleigh!',
    'Glitter, glory and gold for {name}!',
    'From the slopes to the summit: {name} wins it all!',
    'Champion of the Christmas Games: {name}!',
  ],
  'award-most-tumbles': [
    'Most tumbles goes to {name} — a true snow angel in training!',
    '{name} kissed the snow more times than anyone. Dedication!',
    'The Tumble Trophy goes to {name}. Gravity is their biggest fan.',
    '{name} turned falling into an art form. Take a bow — carefully.',
    'Most tumbles: {name}! That is a lot of snow on your hat.',
    '{name} proves that getting up is the real skill. Award earned!',
    'Balance is overrated. {name} wins Most Tumbles!',
    'For services to slapstick: {name}!',
    'Most tumbles: {name}. Somewhere, a snowman is applauding.',
  ],
  'award-speed-demon': [
    'Speed Demon award goes to {name} — blurry fast!',
    '{name} was gone before the countdown finished. Zoom!',
    'Rocket-powered or just eager? {name} takes Speed Demon!',
    'Speed Demon: {name}! Please slow down for the group photo.',
    'Nobody saw {name} pass — only a festive blur.',
    '{name} has nitrous for breakfast. Speed Demon, everyone!',
    'Speedy delivery! {name} takes the Speed Demon award!',
    'Lap times so fast the stopwatch gave up. Well done, {name}!',
    'Speed Demon: {name}. Brakes are optional, apparently.',
  ],
  'award-snow-angel': [
    'Snow Angel award: {name} spent more time making angels than racing!',
    '{name} leaves a beautiful trail of snow angels everywhere.',
    'For outstanding commitment to lying in the snow: {name}!',
    'The Snow Angel award goes to {name} — fluffiest landing technique!',
    '{name} makes falling look heavenly. Snow Angel winner!',
    'Most falls, most fluff, most fun: {name} takes Snow Angel!',
    'Snow Angel: {name}! The lake looks like a snow globe.',
    'Some race. {name} decorates the course with snow angels!',
    '{name} wins Snow Angel — proof that every landing counts.',
  ],
  'award-team-player': [
    'Team Player award goes to {name} — the best teammate a sleigh could ask for!',
    '{name} passed, shared and cheered all the way. Team Player!',
    'For carrying the team with a smile: {name}!',
    'Team Player: {name}! Always there when a present needs catching.',
    '{name} is proof that teamwork makes the sleigh go round.',
    'The Team Player award goes to {name} — generous, gutsy, glorious!',
    'Who needs the spotlight when you have {name} on your team?',
    'Team Player: {name}. Passed more than the cocoa!',
    '{name} cheers louder than anyone and shares every win. Team Player!',
  ],
};

export function roundIntroCategory(roundId: AnnouncerRoundId): RoundIntroCategory {
  return `round-intro-${roundId}`;
}

export function awardCategory(award: AnnouncerAwardId): AwardCategory {
  return `award-${award}`;
}

/** Fill {name} / {place}; missing or blank vars fall back to neutral text so no raw placeholder shows. */
export function formatAnnouncerLine(template: string, vars: AnnouncerVars = {}): string {
  const name = vars.name?.trim() || 'Friend';
  const place = vars.place?.trim() || 'the podium';
  return template.replace(/\{name\}/g, name).replace(/\{place\}/g, place);
}

const lastIndexByCategory = new Map<AnnouncerCategory, number>();

/**
 * Pick a formatted line for `category`, never repeating the previous line for the same category.
 * `rng` defaults to Math.random; pass a seeded generator for deterministic tests.
 */
export function pickLine(category: AnnouncerCategory, vars: AnnouncerVars = {}, rng: Rng = Math.random): string {
  const bank = ANNOUNCER_LINES[category];
  if (!bank || bank.length === 0) throw new Error(`Unknown announcer category: ${String(category)}`);
  const n = bank.length;
  const raw = rng();
  const r = Math.min(0.999999, Math.max(0, Number.isFinite(raw) ? raw : 0));
  const last = lastIndexByCategory.get(category);
  let idx: number;
  if (n === 1) {
    idx = 0;
  } else if (last == null || last < 0 || last >= n) {
    idx = Math.floor(r * n);
  } else {
    idx = Math.floor(r * (n - 1));
    if (idx >= last) idx += 1;
  }
  lastIndexByCategory.set(category, idx);
  return formatAnnouncerLine(bank[idx], vars);
}

/** Convenience wrapper: round intro lines by round id. */
export function pickRoundIntro(roundId: AnnouncerRoundId, vars: AnnouncerVars = {}, rng: Rng = Math.random): string {
  return pickLine(roundIntroCategory(roundId), vars, rng);
}

/** Convenience wrapper: fun-award lines by award id. */
export function pickAward(award: AnnouncerAwardId, vars: AnnouncerVars = {}, rng: Rng = Math.random): string {
  return pickLine(awardCategory(award), vars, rng);
}

/** Reset the no-immediate-repeat memory (useful for tests). */
export function resetAnnouncerHistory(): void {
  lastIndexByCategory.clear();
}
