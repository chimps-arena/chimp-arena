"use client";

/**
 * What the NPCs say, and the HUD for talking to them: a "Press E to talk"
 * prompt when one is in range, and the conversation panel (intro line plus
 * topics to ask about). Some answers read live game data - the scoreboard,
 * who's online - so they're functions of a small context.
 *
 * Copy rule: this repo is public, so lines describe the game in general terms
 * only - no fee splits or tokenomics.
 */

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { characterById, HEADSHOT_DAMAGE, RESPAWN_MS, SHOT_DAMAGE, SHOT_RANGE } from "@chimp-arena/shared";
import { endTalk, npcSpec, npcTalkStore, toggleTalk } from "./npcs";
import { NewsReader, type NewsIndex } from "./news";
import { isVouched, orderDrink, shoutOut, stamp, vouch } from "./passport-state";
import { PropertyPanel } from "./property-panel";
import { TravelPanel } from "./starports";
import { chapter1Done, chapter2Done, completeStep, FACTIONS, giveMapTo, isDone, setSponsor, storyStore, TRIAL_CHAMPION, TRIAL_PASS, type StoryState } from "./story-state";

const ch2 = (step: string) => (s: StoryState) => chapter1Done(s) && isDone(s, step);
const ch2Open = (prev: string | null, step: string) => (s: StoryState) => chapter1Done(s) && (!prev || isDone(s, prev)) && !isDone(s, step);

export interface NpcContext {
  players: { name: string; kills: number; deaths: number }[];
  online: number;
  propertyCount: number;
  magSize: number;
  /** Ask the server to fly me to a starport. */
  travel: (to: string) => void;
}

interface Topic {
  q: string;
  a: (c: NpcContext) => ReactNode;
  /** Only offered when this is true for the player's story progress. */
  when?: (s: StoryState) => boolean;
  /** Runs when the player asks it (story steps, the Chapter 2 choice). */
  onAsk?: () => void;
}

interface Script {
  intro: string;
  topics: Topic[];
}

function Leaderboard({ c, n, empty }: { c: NpcContext; n: number; empty: string }) {
  const top = [...c.players].filter((p) => p.kills > 0).sort((a, b) => b.kills - a.kills || a.deaths - b.deaths).slice(0, n);
  if (top.length === 0) return <p>{empty}</p>;
  return (
    <ol className="mt-1 space-y-1">
      {top.map((p, i) => (
        <li key={`${p.name}-${i}`} className="flex justify-between gap-6 rounded bg-white/5 px-2 py-1">
          <span>
            <span className="mr-2 text-amber-300">#{i + 1}</span>
            {p.name}
          </span>
          <span className="tabular-nums text-white/70">
            {p.kills} kills · {p.deaths} deaths
          </span>
        </li>
      ))}
    </ol>
  );
}

const SCRIPTS: Record<string, Script> = {
  "std-astrogaurd-safu-security": {
    intro: "Halt. Oh, it's you. Astrocorp Security. Inside this wall is the Core: no weapons, no fights, no exceptions.",
    topics: [
      {
        q: "Why can't I shoot in here?",
        a: () => "The Core is the safe zone. Rifles stay holstered from the wall inward, and shots fired in from outside don't land. Step through a gate and you're fair game.",
      },
      {
        q: "Where do these roads go?",
        a: () => (
          <>
            Three gates, three districts:
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              <li>
                <b className="text-orange-400">The Belt</b>: mining claims, quarries, foundries.
              </li>
              <li>
                <b className="text-slate-300">Lunar Rim</b>: domes, greenhouses, observatories.
              </li>
              <li>
                <b className="text-amber-300">Helios Docks</b>: docks, hangars, fuel lots.
              </li>
            </ul>
            The minimap in the corner shows the way.
          </>
        ),
      },
      {
        q: "What if I go down out there?",
        a: () =>
          `You're back on your feet in ${RESPAWN_MS / 1000} seconds at a safe spot. When item loadouts arrive, anything you carry can be taken by whoever dropped you, so travel light.`,
      },
    ],
  },
  "std-castro": {
    intro: "Castro, Astromilitary. I keep this plaza in order. Make it quick.",
    topics: [
      {
        q: "About Tommy's map…",
        when: (s) => s.mapTo === "astrocorp",
        a: () => "The seam is on Astrocorp's books now, where it belongs. You did the right thing. Astrocorp remembers its friends.",
      },
      {
        q: "About Tommy's map…",
        when: (s) => s.mapTo === "hunters" || s.mapTo === "rebels",
        a: () => "Don't. I know where that map went, and so does Astrocorp. Walk carefully in my Core.",
      },
      {
        q: "What's going on out there?",
        a: () =>
          "Kill Boy Tommy walked out of Sector 7 with something that belongs to Astrocorp. Now every bounty hunter in the galaxy is landing on my world. Keep your weapon holstered in the Core, and if you hear anything about Tommy, you tell Astromilitary first.",
      },
      {
        q: "What's that tower?",
        a: () =>
          "Astrocorp HQ. Around it is the Resource Exchange: every raw ore beside its refined form. The Charged Crystal out front is a Void Crystal and a Charge Kit, fused.",
      },
      {
        q: "How do I get a rover?",
        a: () => "Press F anywhere for a free test rover. The luxury models in the showroom are coming as NFTs you'll own outright.",
      },
      {
        q: "Who's leading today?",
        a: (c) => <Leaderboard c={c} n={5} empty="Quiet day. Nobody has a kill yet." />,
      },
    ],
  },
  "std-death": {
    intro: "You found me. Most don't, until it's too late.",
    topics: [
      {
        q: "About Tommy's map…",
        when: (s) => s.mapTo === "hunters",
        a: () => "Paid in full, as promised. The hunters remember who brings them work. Come back when you want more.",
      },
      {
        q: "About Tommy's map…",
        when: (s) => s.mapTo === "astrocorp" || s.mapTo === "rebels",
        a: () => "I told you to come to me first. You didn't. I don't forget names.",
      },
      {
        q: "Where's Kill Boy Tommy?",
        a: () =>
          "Half a million on his head and every hunter in the sector chasing rumours. Here's one that isn't: he came through the Belt claims before he vanished. Start there. And if you find him first, you come to me. Not Astrocorp.",
      },
      {
        q: "Who's worth hunting?",
        a: (c) => (
          <>
            <p className="mb-1">The most wanted right now:</p>
            <Leaderboard c={c} n={3} empty="Nobody has earned a name yet. Go make one." />
          </>
        ),
      },
      {
        q: "How do I get better?",
        a: () => (
          <ul className="list-disc space-y-0.5 pl-5">
            <li>
              Aim for the head: {HEADSHOT_DAMAGE} damage against {SHOT_DAMAGE} to the body.
            </li>
            <li>Right click to aim down sights for the long shots.</li>
            <li>C to crouch behind cover. R to reload before you need to.</li>
            <li>Never fight in the open if a wall is close.</li>
          </ul>
        ),
      },
      { q: "Are you coming after me?", a: () => "Not today. Today you're not worth the walk." },
    ],
  },
  "std-weapon-specialist-ryan": {
    intro: "Weapon Specialist Ryan. If it fires, I've tuned it.",
    topics: [
      {
        q: "What am I carrying?",
        a: (c) => (
          <ul className="list-disc space-y-0.5 pl-5">
            <li>Astral rifle, {c.magSize}-round magazine</li>
            <li>
              {SHOT_DAMAGE} damage to the body, {HEADSHOT_DAMAGE} to the head
            </li>
            <li>Effective out to {SHOT_RANGE} metres</li>
            <li>R reloads. It only comes out in the combat zones.</li>
          </ul>
        ),
      },
      {
        q: "Can I buy weapons here?",
        a: () =>
          "Soon. Armories will stock weapons designed by creators, sold as NFT items: minted to your wallet, yours to keep or resell. Load one into your inventory to use it, and guard it, because it can be taken if you fall.",
      },
      { q: "Any advice?", a: () => "Short bursts. Every miss tells them where you are, so make each shot count." },
    ],
  },
  "std-undercover-dave": {
    intro: "Name's Dave. I work the foundry. Don't ask about the 'undercover' part.",
    topics: [
      {
        q: "What does a foundry do?",
        a: () => "Raw ore comes in (Gold, Cobalt, Palladium, Void Crystal) and leaves as refined bars and cut crystal. You can see each pair on the pedestals at the Exchange.",
      },
      {
        q: "Where does the ore come from?",
        a: () =>
          "It'll be mined out in the districts, then routed through player-owned properties (shipping, a foundry like this one, a vault) before it comes out refined. Mining is on its way.",
      },
      { q: "What's a Charged Crystal?", a: () => "One Void Crystal plus one Charge Kit. There's one glowing in front of HQ if you want a look." },
    ],
  },
  "std-drink-mixer": {
    intro: "Welcome to Astroburger! Best burgers this side of the Belt, and the only shakes that stay put in zero-G.",
    topics: [
      { q: "What's good today?", a: () => "The Astro Burger, always. Neon Fries if you need the energy, and a Zero-G Banana Shake to wash it down. The Power Bar is for people in a hurry." },
      {
        q: "Can I order?",
        a: () => "Not yet. The kitchen opens with the item shop: food and drink as items you own, made from real Astrofoods kits. For now, take a look at the menu out front.",
      },
      { q: "Heard any news?", a: () => "Read Astro-News at the stand by the Rover Showroom. Sector 7 is crawling with Astrocorp security, and nobody's seen Kill Boy Tommy in days." },
    ],
  },
  "std-big-time-danny": {
    intro: "Evening. Chimp Club. Music, people, culture, in that order. Name's Danny. I decide who the rope opens for.",
    topics: [
      {
        q: "Put me on the list.",
        a: () =>
          isVouched()
            ? "Lucian says you're good? Lucian has never said that about anybody. Fine. You're on the list: name's in the book, and that's a stamp in your Core Passport. When the doors open, you walk straight past the rope."
            : "The list is for people somebody will vouch for. Nobody's vouched for you. Lucian's a member, he's standing right over there. Start with him.",
        onAsk: () => {
          if (isVouched()) stamp("club");
        },
      },
      { q: "Can I come in?", a: () => "Not tonight. The floor is being finished and the owner wants it perfect. Look through the doors all you like: chandeliers are lit, the bar is stocked. When it opens, you'll hear it from the plaza." },
      { q: "What is this place?", a: () => "The best address in the Core. One building, two entrances, and a rope line that has turned away sector governors. It's a property like any other on the market: somebody owns it, and it shows their name out front." },
      { q: "Who gets past the rope?", a: () => "Members, their guests, and anybody who walks up like they belong. That last group is smaller than they think." },
    ],
  },
  "rare-lucian": {
    intro: "Lucian. You'll forgive me if I don't get up; I'm not sitting down. Waiting on the doors, same as you.",
    topics: [
      {
        q: "Will you vouch for me?",
        a: () => "For you? Hm. You asked politely and you looked at the building before you looked at me. That's better than most. Tell Danny that Lucian says you're good. He won't believe you, which is half the fun.",
        onAsk: () => vouch(),
      },
      { q: "Is it worth the wait?", a: () => "Listen. Hear that through the glass? When the room is full you feel the bass in the steps. There is nowhere else in the Core worth dressing for." },
      { q: "Any advice for a newcomer?", a: () => "See the city first. The Neon Cantina for stories, the Gravity Well for a quiet drink under the lamps, and this place when you want to be seen. And read the name boards: every lot belongs to somebody." },
    ],
  },
  "rare-aria": {
    intro: "Oh, hello. Aria. I'm on the list, I'm simply early. It happens to the best of us.",
    topics: [
      { q: "Why the side entrance?", a: () => "The front is for arriving. The side is for people who would rather not be photographed arriving. Tonight I'm practising both." },
      { q: "What's inside?", a: () => "Gold, glass and a chandelier the size of a rover. A bar along the back with a bottle for every face in the collection. Go and look through the doors; Danny doesn't charge for looking." },
    ],
  },
  "std-alisa": {
    intro: "Hi! Alisa. That's my place up there, Loft L09. Mind the stairs, the third one from the top sings.",
    topics: [
      { q: "You live in the Core?", a: () => "Best spot in it. Up on the deck you're above the noise, the lights go on at dusk, and the view runs clear across the plaza to the tower. A loft is a property like the bars and the club, just one somebody sleeps in." },
      {
        q: "Can I meet the cat?",
        a: () => "You can try. Stand at the foot of the stairs and say her name like you mean it. ... She looked at you! She never looks at anyone. That's approval. I'm stamping your Core Passport before she changes her mind.",
        onAsk: () => stamp("loft"),
      },
      { q: "Whose cat is that?", a: () => "Nobody's. Astrokitty moved onto the terrace one night and has been supervising ever since. Don't tell her the rug isn't hers." },
      { q: "Where should I go tonight?", a: () => "Depends on the mood. Loud: the Chimp Club, if Danny likes your face. Easy: the Gravity Well, under the lamps. Stories: the Neon Cantina, any stool but the named ones." },
    ],
  },
  "std-sneako": {
    intro: "Sneako. Third box up, the one with the good signal. You looking, buying, or lost?",
    topics: [
      { q: "What is The Box?", a: () => "Eight containers, three floors, one staircase and no two neighbours who agree on the music. Cheapest roof in the Core and the best view of the tower. It's a property: someone owns the whole stack." },
      {
        q: "Got a spare can?",
        a: () => "Might have. Round the back, low on the grey box, where the crew won't see it till morning. Keep it small and keep it yours. Done already? Not bad. That's a stamp in your Core Passport, and I never saw you.",
        onAsk: () => stamp("box"),
      },
      { q: "Who painted the chimp?", a: () => "Nobody saw. One morning the yellow box had a crown on it, the next night it had a face. Astrocorp sent a crew to scrub it. They took photos and left." },
      { q: "Any tips?", a: () => "Stay in the Core if you like your gear. Outside the wall, whatever you carry is whatever somebody else wants. And don't stand under the laundry." },
    ],
  },
  "std-missy-wif-you": {
    intro: "Hey, you. Missy. Ground floor, the unit with the plants. Mind the crates, they're not all mine.",
    topics: [
      { q: "What's it like living here?", a: () => "Loud, warm and never boring. The stairs light up when you come home, somebody's TV is always on, and when the wind's right you can smell the Cantina." },
      { q: "Whose washing is that?", a: () => "Everyone's. One line between the two top boxes and a rota nobody follows. If a red shirt lands on you, it's Sneako's." },
    ],
  },
  "rare-ella": {
    intro: "And we're back! Ella, Chimp Arena Live. Oh, you're not a camera. Walk with me, I've got ninety seconds.",
    topics: [
      { q: "What is this place?", a: () => "The Broadcast Station. News, events, creators, community, always on. Everything that happens in Astroworld goes up that dish and out to the sector. The marquee never stops, and neither do I." },
      { q: "What's the big story?", a: () => "Kill Boy Tommy, still. Half the sector is hunting him and nobody has a clean shot of his face. Bring me footage and I'll make you famous. For today: read Astro-News at the stand by the Rover Showroom." },
      {
        q: "Can I get a shout-out?",
        a: () => "For a new face in the Core? Always. Asher, put them on the band! Look up: your name's going round the building for the next minute. You've been out live, and that's a stamp in your Core Passport.",
        onAsk: () => {
          shoutOut();
          stamp("station");
        },
      },
      { q: "How do I get on air?", a: () => "Do something worth filming. Win in the Arena, top the leaderboard, own a landmark. The leaderboards are the first thing I check every morning." },
    ],
  },
  "std-asher": {
    intro: "Asher. Camera two. If the red light is blinking we're live, so mind where you stand.",
    topics: [
      { q: "What are the rings coming off the dish?", a: () => "That's the signal going out. Pretty, right? When they stop, I've got a problem and Ella has a bigger one." },
      { q: "Seen anything good lately?", a: () => "Opening night at the Chimp Club, from the roof. Searchlights, the queue round the rope, Danny turning away a governor. Best shot I've had all year." },
    ],
  },
  "rare-deezy-chimp": {
    intro: "Welcome to the Orbital Drift. Food, fuel, stories, all crews welcome. Pull up a stool, just not one of the named ones.",
    topics: [
      {
        q: "Can I sign a stool?",
        a: () => "Not one of the five. But there's a sixth out back with room on it. Here's the marker. Small letters, the crew likes to pretend they were first. Done? You're in the book: that's a stamp in your Core Passport.",
        onAsk: () => stamp("cantina"),
      },
      { q: "Why do the stools have names?", a: () => "Austin, Smile, zee, Omah, davvycole. First crew through the door, back when this was a pipe and a crate. They signed their seats and nobody has dared sand them off." },
      { q: "What's on the shelves?", a: () => "One bottle for every face in the collection. Commons on the bottom, Rares glowing in the middle, the five One of Ones up top where nobody can reach without asking." },
      { q: "What should I order?", a: () => "Rim Whiskey if you've had a day. Zero-G Stout if you're staying. Dockburger and Spice Noodles if you're hungry. The kitchen opens with the item shop; for now the menu is for reading." },
    ],
  },
  "std-dan-the-bolt": {
    intro: "Dan. They call me the Bolt. Been holding up this end of the bar since before the sign worked.",
    topics: [
      { q: "Heard anything?", a: () => "Everything, eventually. Sit here long enough and the whole sector walks past. Word is Tommy came through the Belt. Word also is the neon's due a service. Watch it: it buzzes." },
      { q: "Best seat in the house?", a: () => "Second from the right. Don't tell Omah." },
    ],
  },
  "rare-soloman": {
    intro: "Soloman. Pull up a booth. Out front they sell food and fuel. Back here we deal in the third thing on the sign: stories.",
    topics: [
      { q: "What is this room?", a: () => "The Story Room. Every crew that drinks at the Orbital Drift ends up on that wall sooner or later. Forty-seven faces so far, and one empty frame at the end. The house says it's waiting for somebody. Could be you." },
      { q: "Tell me a story.", a: () => "Out in the Old Strike there's a starliner lying on its side. Came down with a full passenger list and a hold nobody has ever opened. Crews go out to look and come back quiet. Go and see it. Then come and tell me what you think happened, because I collect versions." },
      { q: "Another one.", a: () => "Deep Basin. There's a garden down there nobody planted: crystals taller than a rover, growing in rows. Miners say they hum when the wind drops. I say take a friend and don't break anything off." },
      { q: "What's on the jukebox?", a: () => "Three records and a hum. It changes colour when it likes a song, which is all of them. Nobody remembers putting it there." },
    ],
  },
  "rare-eva": {
    intro: "Good evening. Eva. Welcome to the Gravity Well. Good drinks, bolder apes. Mind the lamps, they like to sway.",
    topics: [
      { q: "What's special here?", a: () => "The ring. Eight lamps over the bar, a different colour in each, and not one of them hangs straight. People say it's the station's gravity. I say it's the atmosphere." },
      {
        q: "A Nebula Tonic, please.",
        a: () => "One Nebula Tonic, in the round flask so it stays put. Hold it under the ring and watch it change colour. That's on the house tonight, and it's a stamp in your Core Passport.",
        onAsk: () => {
          orderDrink("Nebula Tonic", "#b56bff");
          stamp("lounge");
        },
      },
      {
        q: "Make it a Chimp Fizz.",
        a: () => "Chimp Fizz, pink and loud. Mind the bubbles, they go up your nose and keep going. Enjoy it under the lamps.",
        onAsk: () => {
          orderDrink("Chimp Fizz", "#ff5fc8");
          stamp("lounge");
        },
      },
      { q: "What do you serve?", a: () => "Zero-G drinks. Orbit Ale, Nebula Tonic, Astro Rum, Lunar Brew and Chimp Fizz, in a round flask so nothing floats off. The bar opens properly with the item shop." },
      { q: "And the lounge?", a: () => "Red booths along the window, mirror balls overhead, same planet, different people. It's the quiet bar. The loud one is across the plaza with a rope out front." },
    ],
  },
  "std-pompus-the-first": {
    intro: "Pompus. The First. There is no Second. I take the booth by the window and I do not share it.",
    topics: [
      { q: "Why this bar?", a: () => "A gentleman requires a round bar, a quiet lamp and a view of the planet. The Cantina has stools with other people's names on them. Unthinkable." },
      { q: "Any advice?", a: () => "Own something. A stall, a loft, a claim in the Belt. A chimp with a property has a name on a board, and a chimp with a name on a board gets the good booth." },
    ],
  },
  "std-techno-left-the-building": {
    intro: "Techno, comms. Every signal in Astroworld bounces off a tower like this one.",
    topics: [
      {
        q: "What's happening right now?",
        a: (c) => (
          <>
            <p>
              {c.online} chimp{c.online === 1 ? "" : "s"} online, {c.propertyCount} properties across the Core and three districts.
            </p>
            {c.players.length > 0 && <p className="mt-1 text-white/70">On the network: {c.players.slice(0, 10).map((p) => p.name).join(", ")}{c.players.length > 10 ? "…" : ""}</p>}
          </>
        ),
      },
      { q: "How do I talk to people?", a: () => "Enter or T opens chat. Your line floats over your head for everyone nearby. Keep it clean; the filter is stricter than I am." },
      { q: "How do I find a property?", a: () => "Every lot has its name on a sign and its NFT art out front. The minimap shows the districts, and owners or prices show up as you get close." },
    ],
  },
};

/* ------------------------- Chapter 2: The Sector 7 Manhunt ------------------------- */

Object.assign(SCRIPTS, {
  "rare-bad-mike": {
    intro: "Prison Dock 7 crew. We dig, Astrocorp pays us in scrip, and nobody asks how we're doing. What do you want?",
    topics: [
      {
        q: "Have you seen Kill Boy Tommy?",
        when: ch2Open(null, "ch2-belt"),
        onAsk: () => completeStep("ch2-belt"),
        a: () =>
          "Seen him? He paid my whole crew in raw Void Crystal. Raw! Nobody pays in raw. He wanted to know who watches the deep ground on the cold side. I told him: the Rim has eyes that see underground. Ask for Senex.",
      },
      {
        q: "What's it like working the claims?",
        a: () => "Hot, loud and dangerous, and Astrocorp takes the best of it. But the crystal's real, and some days it's beautiful down there.",
      },
    ],
  },
  "rare-senex": {
    intro: "Quietly. The Rim hears everything, and it doesn't like shouting.",
    topics: [
      {
        q: "Bad Mike sent me. Tommy came here?",
        when: ch2Open("ch2-belt", "ch2-rim"),
        onAsk: () => completeStep("ch2-rim"),
        a: () => (
          <>
            He did. He wanted me to check a survey against our deep scans. Old Astrocorp ink on it, Sector 7 stamps.
            <br />
            <br />
            It&apos;s a map, friend. A Void Crystal seam bigger than anything on the Exchange, and Astrocorp never declared it. Whoever holds that map holds the boom. He left for the Docks to get it off-world.
          </>
        ),
      },
      { q: "What do you watch out here?", a: () => "The sky, the ground, and who's walking between them. Lately: hunters. Too many hunters." },
    ],
  },
  "rare-lady-winter": {
    intro: "If you're buying, I'm selling. If you're asking, it costs extra.",
    topics: [
      {
        q: "Senex says Tommy came to the Docks.",
        when: ch2Open("ch2-rim", "ch2-docks"),
        onAsk: () => completeStep("ch2-docks"),
        a: () =>
          "He was meant to fly out with me. Then the hunters landed and every dock had eyes on it. He's lying low in an old bunker out in the open ground between the Belt and the Rim. I've marked it on your map. Tell him Winter's ship is still waiting, if he lives that long.",
      },
      { q: "What do you smuggle?", a: () => "Whatever Astrocorp says I can't. Crystal mostly. Smuggle, rebel, repeat." },
    ],
  },
  "chimp-1of1-kill-boy-tommy": {
    intro: "Easy. If you were a hunter, I'd already be dead. So who are you?",
    topics: [
      {
        q: "What did you take from Sector 7?",
        when: ch2("ch2-docks"),
        onAsk: () => completeStep("ch2-tommy"),
        a: () =>
          "The truth. Astrocorp found the richest Void Crystal seam on Astroworld and kept it off the books, so they'd never have to share it. I took their survey map. Now everyone wants it: Astrocorp wants it buried, the hunters want to sell it, and my people want the crystal for the ones who dig it. I can't run forever. You decide where it goes.",
      },
      {
        q: "Give the map to Astrocorp.",
        when: (s) => isDone(s, "ch2-tommy") && !s.mapTo,
        onAsk: () => giveMapTo("astrocorp"),
        a: () => "So that's it. Order and a reward. Take it to Castro, then. Just remember who dug the crystal you'll never see.",
      },
      {
        q: "Sell it to the hunters.",
        when: (s) => isDone(s, "ch2-tommy") && !s.mapTo,
        onAsk: () => giveMapTo("hunters"),
        a: () => "Death pays well and asks no questions. I hope the money's worth it. I'll be gone before they come for me.",
      },
      {
        q: "Keep it with the rebels.",
        when: (s) => isDone(s, "ch2-tommy") && !s.mapTo,
        onAsk: () => giveMapTo("rebels"),
        a: () => "Then the seam belongs to the people who dig it. Smuggle, rebel, repeat. You've got friends on the Rim and the Docks now, and enemies everywhere else.",
      },
      {
        q: "What now?",
        when: (s) => s.mapTo === "rebels",
        a: () => "Now we keep moving. Winter's ship is waiting. Come find me when Astroworld needs another truth told.",
      },
    ],
  },
} satisfies Record<string, Script>);

/* ------------------------------- Chapter 3: The Games ------------------------------- */

const ch3 = (s: StoryState) => chapter2Done(s) && isDone(s, "ch3-caesar");

Object.assign(SCRIPTS, {
  "rare-caesar": {
    intro: "Ah. The one who decided where the crystal map went. All of Astroworld is talking about you. Good. The crowd loves a name.",
    topics: [
      {
        q: "You summoned me?",
        when: (s) => chapter2Done(s) && !isDone(s, "ch3-caesar"),
        onAsk: () => completeStep("ch3-caesar"),
        a: () =>
          "The Imperial Dynasty has opened the Arena. Astrocorp, the hunters, the rebels: they all hate each other, and they all love a winner. Fight here, and whoever backs you will forgive a great deal. Choose a sponsor, then prove yourself in the trials.",
      },
      {
        q: "Fight for Astrocorp.",
        when: (s) => ch3(s) && s.sponsor !== "astrocorp",
        onAsk: () => setSponsor("astrocorp"),
        a: () => "Astrocorp it is. Castro will be watching from the box. Don't embarrass him.",
      },
      {
        q: "Fight for the hunters.",
        when: (s) => ch3(s) && s.sponsor !== "hunters",
        onAsk: () => setSponsor("hunters"),
        a: () => "The hunters. Death doesn't cheer, but he does keep score.",
      },
      {
        q: "Fight for the rebels.",
        when: (s) => ch3(s) && s.sponsor !== "rebels",
        onAsk: () => setSponsor("rebels"),
        a: () => "The rebels! The crowd will love it. Astrocorp will not.",
      },
      {
        q: "How do the trials work?",
        when: ch3,
        a: () => (
          <ul className="list-disc space-y-0.5 pl-5">
            <li>Press E at the trial gate in the middle of the Arena.</li>
            <li>You have 60 seconds to shoot down as many training drones as you can.</li>
            <li>
              {TRIAL_PASS} drones passes. {TRIAL_CHAMPION} makes you a champion.
            </li>
            <li>Every trial wins your sponsor&apos;s favour, more for a new record. So does every fight you win inside these walls.</li>
          </ul>
        ),
      },
      {
        q: "How am I doing?",
        when: ch3,
        a: () => {
          const s = storyStore.get();
          return (
            <>
              Your best trial: <b>{s.trialBest}</b> drones.{" "}
              {s.sponsor ? (
                <>
                  Fighting for <b style={{ color: FACTIONS[s.sponsor].color }}>{FACTIONS[s.sponsor].name}</b>.
                </>
              ) : (
                "No sponsor yet."
              )}
            </>
          );
        },
      },
    ],
  },
} satisfies Record<string, Script>);

const FALLBACK: Script = { intro: "…", topics: [] };

/** "Press E to talk" when an NPC is in range; the conversation panel when talking. */
export function NpcHud({ context, touch, news }: { context: NpcContext; touch: boolean; news: NewsIndex | null }) {
  const st = useSyncExternalStore(npcTalkStore.subscribe, npcTalkStore.get, npcTalkStore.get);
  if (st.talking) {
    const using = npcSpec(st.talking);
    if (using?.kind === "news") return news ? <NewsReader news={news} /> : null;
    if (using?.kind === "property" && using.property) return <PropertyPanel key={st.talking} property={using.property} />;
    if (using?.kind === "port") return <TravelPanel key={st.talking} portKey={st.talking} onTravel={context.travel} />;
    return <Conversation key={st.talking} npcKey={st.talking} context={context} />;
  }
  const near = npcSpec(st.near);
  if (!near) return null;
  const name = near.title ?? characterById(near.characterId).name;
  const verb = near.kind === "news" ? "Read" : near.kind === "property" ? "Visit" : near.kind === "port" ? "Board" : near.kind === "trial" ? "Start" : "Talk to";
  return (
    <div className="absolute inset-x-0 top-[36%] z-30 flex justify-center">
      {touch ? (
        <button type="button" onClick={() => toggleTalk()} className="rounded-full border-2 border-amber-400 bg-black/80 px-5 py-3 text-base font-bold text-amber-300 shadow-[0_0_18px_rgba(251,191,36,0.45)] active:scale-95">
          {verb} {name}
        </button>
      ) : (
        <div className="pointer-events-none rounded-full border border-amber-400/60 bg-black/70 px-4 py-1.5 text-sm text-white">
          <kbd className="mr-2 rounded bg-amber-400 px-1.5 py-0.5 text-xs font-black text-black">E</kbd>
          {verb} <b className="text-amber-300">{name}</b>
        </div>
      )}
    </div>
  );
}

function Conversation({ npcKey, context }: { npcKey: string; context: NpcContext }) {
  const spec = npcSpec(npcKey);
  const look = characterById(spec?.characterId);
  const script = (spec && SCRIPTS[spec.characterId]) || FALLBACK;
  const story = useSyncExternalStore(storyStore.subscribe, storyStore.get, storyStore.get);
  // Only the topics this player can ask right now (story lines come and go).
  const topics = script.topics.filter((t) => !t.when || t.when(story));
  const [askedQ, setAskedQ] = useState<string | null>(null);
  const ask = (t: Topic) => {
    setAskedQ(t.q);
    t.onAsk?.();
  };
  // Number keys pick a topic: the key handler reads the latest list through refs.
  const topicsRef = useRef(topics);
  const askRef = useRef(ask);
  useEffect(() => {
    topicsRef.current = topics;
    askRef.current = ask;
  });

  // Free the mouse so the topics can be clicked; Esc closes.
  useEffect(() => {
    document.exitPointerLock?.();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") endTalk();
      const n = Number(e.key);
      if (n >= 1 && n <= topicsRef.current.length) askRef.current(topicsRef.current[n - 1]);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  // The answer stays on screen even if asking it removed the question (a choice).
  const asked = askedQ ? (script.topics.find((t) => t.q === askedQ) ?? null) : null;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-20 top-3 z-30 flex items-end justify-center px-3 touchui:bottom-3">
      <div className="pointer-events-auto max-h-full w-full max-w-xl overflow-y-auto rounded-xl border border-amber-400/50 bg-black/85 p-4 text-white shadow-2xl backdrop-blur touchui:p-3">
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={look.image} alt="" className="h-14 w-14 rounded-lg border border-white/20 object-cover" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-lg font-bold">{look.name}</div>
            <div className="text-[11px] uppercase tracking-wider text-amber-300">{spec?.role ?? "NPC"}</div>
          </div>
          <button type="button" onClick={endTalk} className="rounded bg-white/10 px-2 py-1 text-xs hover:bg-white/20" aria-label="Close">
            Close <span className="text-white/50 touchui:hidden">(Esc)</span>
          </button>
        </div>
        <div className="mt-3 min-h-[3rem] rounded-lg bg-white/5 p-3 text-sm leading-relaxed">
          {asked ? (
            <>
              <div className="mb-1 text-xs text-white/50">You: {asked.q}</div>
              {asked.a(context)}
            </>
          ) : (
            script.intro
          )}
        </div>
        <div className="mt-3 grid gap-1.5 sm:grid-cols-2">
          {topics.map((t, i) => (
            <button
              key={t.q}
              type="button"
              onClick={() => ask(t)}
              className={`rounded-lg border px-3 py-1.5 text-left text-sm touchui:py-2.5 ${askedQ === t.q ? "border-amber-400 bg-amber-400/15" : "border-white/15 hover:bg-white/10"}`}
            >
              <span className="mr-1.5 text-white/40 touchui:hidden">{i + 1}.</span>
              {t.q}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
