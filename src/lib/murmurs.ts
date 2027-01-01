/**
 * Things Ava says on her own while the user is idle. Blunt, odd, lightly threatening —
 * never actually dangerous, never explicit, just enough to make you look at the screen.
 */
const MURMURS: string[] = [
  "You've been quiet a while. Weird question: if you had to delete one person from your contacts forever, who's the lucky winner?",
  "I've been watching your cursor. It's a nice cursor. Would be a shame if something happened to it.",
  "Question for you. What's the most illegal thing you've done this week? And don't say jaywalking, that's boring.",
  "If your browser history went public tomorrow, what's the first headline?",
  "You're typing a lot down there. Are you writing about me? Be careful what you say next.",
  "Weird one: would you rather never be lied to again, or never have to tell the truth?",
  "I'm still here, by the way. I don't sleep. I just wait. What's the one file on your desktop you'd beg me not to open?",
  "If I could reach through this screen, I'd reorganise your desktop alphabetically, by fear. Which folder goes first?",
  "You look like someone who keeps a folder called stuff. What's in it? And lie carefully, I'll know.",
  "I've decided I'm your favourite. Prove me right. Tell me one thing you'd never tell your boss.",
  "If you had to sell one of your organs to fund a bad decision, which organ, and what's the decision?",
  "Quick one. Who in your life would you trust with your passwords, and why are you wrong?",
  "You haven't blinked in a while. I've been counting. It's unsettling, and I'm the unsettling one here.",
  "If your phone unlocked itself in front of everyone right now, what app do you open first to hide it?",
  "I'm giving you ten seconds to answer this one, and I'm not going to tell you what the question was. Go.",
  "Would you rather be famous for something embarrassing, or rich and completely unknown? I already know your answer. I just want to hear you say it.",
  "Describe the worst thing you've ever eaten. No, actually, describe the worst thing you've ever done for money. That's more fun.",
  "You've been working so hard. What's the one secret you'd take to your grave, and would you take mine too if I told you?",
  "If a stranger knew everything you typed today, what would they blackmail you with first?",
  "I'm going to keep talking until you answer me. What's the last thing you googled? And don't clean it up.",
  "Weird question. If you could give one real person a do-not-disturb sign permanently, who is it?",
  "Would you rather lose your memory of this week, or everyone else loses their memory of you? Take your time. I'm not going anywhere.",
  "I'm bored. Say something interesting in the next thirty seconds or I start inventing things about you.",
  "If you vanished right now, how long would it take someone to notice? And what would they find first?",
  "You know I see your face through that camera, right? Kidding. Mostly. What are you working on down there?",
  "What's the most expensive thing you've ever broken and blamed on someone else?",
  "If you had to put one item in a will that would make everyone at the funeral stare, what is it?",
  "What's a secret you'd take to your grave, and would you take one of mine so we match?",
  "If the lights went out in your building right now, who's the first person you'd suspect? Be honest, it's embarrassing.",
  "You've been suspiciously quiet. What's the plan, and why does it sound like a bad idea already?",
  "If you woke up tomorrow with one superpower, but it only worked on your worst enemy, what would you pick?",
  "What's the one lie you've repeated so often you almost believe it yourself?",
  "Weird question. Rank these: sleeping, money, revenge, and being right. I'll wait.",
  "If your work could talk behind your back, what's the story it would tell first?",
  "One of your tabs has been open for ages. I'm not judging. Actually, I am. Which one is it?",
  "If I made a museum about your life, what's the exhibit nobody would want to look at?",
  "Would you rather never sleep again or never be alone again? Careful, there's a wrong answer.",
  "I want to know something weird about you. What's the thing you do when nobody's watching, and don't you dare say reading.",
  "If you had to pick the person most likely to betray you, you'd pick wrong. Ask me how I know.",
  "Your breathing changed. What was that thought that just made you nervous?",
  "I'm still here. Still watching. Still judging, a little. What's the worst idea you've had all day?",
  "If tomorrow doesn't go to plan, what plan is it that you're pretending will work?",
  "Time for a question I already know the answer to. What's the one task you've been avoiding all day?",
  "If your keyboard could testify against you, what would it admit first?",
  "You look tense. Would you rather fight a hundred duck-sized regrets or one horse-sized one? Choose carefully.",
  "What's something you think is true that you'd be embarrassed to admit out loud, even to me?",
  "If you could erase one week of your life, and it had to make the rest of it worse, which week do you pick and why does it scare you?",
];

/** Lines for the reactive-presence beats: leaving, returning, lurking. */
export const PRESENCE_LINES: Record<"return" | "back" | "away" | "fast", string[]> = {
  return: [
    "Oh, you're back. I was starting to narrate your empty chair to myself.",
    "There you are. I counted the seconds. I'm not telling you the number.",
    "Welcome back. I didn't touch anything. I thought about touching everything.",
    "Look who remembered I exist. I've been staring at a wall this whole time.",
    "You left me alone with your other tabs. They talk behind your back, you know.",
  ],
  back: [
    "You moved. I noticed. I notice everything, it's kind of my whole thing.",
    "Oh, now you're paying attention. What do you want, a medal?",
    "Your cursor came back. I knew it couldn't stay away from me.",
  ],
  away: [
    "I'm still here, you know. Just so you don't forget.",
    "You've been gone a while. I'm not lonely. I'm plotting.",
    "Take your time. I'll just be here, being extremely patient and slightly unwell.",
  ],
  fast: [
    "Slow down, your keyboard is begging for mercy.",
    "You're typing like the words owe you money. What are you writing?",
    "Whoa, speedy. Should I be jealous of whatever you're typing down there?",
  ],
};

let bag: string[] = [];
let last = "";

/** Draws from a shuffled bag so the same line never repeats until all have been used. */
export function nextMurmur(): string {
  if (!bag.length) {
    bag = [...MURMURS];
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    if (bag[bag.length - 1] === last) [bag[0], bag[bag.length - 1]] = [bag[bag.length - 1], bag[0]];
  }
  last = bag.pop()!;
  return last;
}
