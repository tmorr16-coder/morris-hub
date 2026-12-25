// Reading skills for a child's own path, first grade up through fourth.
//
// The early ones are listening: Buddy says a word and the child finds it among
// words that differ by one sound. After that the child reads for himself and
// taps the answer; Buddy says only the instruction, and reads the words aloud
// on the second miss, as the hint. All the sentences and stories were written
// for this app.

import { int } from "../workbook";
import { mix } from "./math";
import type { PathProblem, PathSkill } from "./types";

type R = () => number;
const pick = <T,>(r: R, list: readonly T[]): T => list[int(r, 0, list.length - 1)];
const skill = (id: string, grade: number, title: string, goal: string, make: (r: R) => PathProblem): PathSkill => ({ id, grade, title, goal, make });

// ── Hear it, find it ────────────────────────────────────────────────────────
/** Each row is a family of look-alike words; any of them can be the one Buddy says. */
function hear(rows: string, tip: string): (r: R) => PathProblem {
  const list = rows.trim().split(/\s*\|\s*/).map((s) => s.trim().split(/\s+/));
  return (r) => {
    const row = pick(r, list), word = pick(r, row);
    return { kind: "choice", display: "Tap the word you hear", say: `Tap the word: ${word}.`, written: "Tap the word you hear.", answer: word, choices: mix(r, word, row.filter((w) => w !== word)), steps: [tip, "Say each word slowly. Listen for the sound that is different.", `The word is ${word}.`] };
  };
}

// ── Read it, pick the word ──────────────────────────────────────────────────
/** One line per problem: question = answer / wrong / wrong. */
function ask(rows: string, say: string, tip: string, why = (q: string, a: string) => (q.includes("___") ? q.replace("___", a) : `It is ${a}.`)): (r: R) => PathProblem {
  const list = rows.trim().split("\n").map((line) => { const [q, rest] = line.split(" = "); const [a, ...wrong] = rest.split(" / ").map((s) => s.trim()); return { q: q.trim(), a, wrong }; });
  return (r) => { const { q, a, wrong } = pick(r, list); return { kind: "choice", display: q, say, answer: a, choices: mix(r, a, wrong), steps: [tip, `Listen: ${q.replace("___", "blank")} Try each word in your head.`, why(q, a)] }; };
}

// ── Read a story, answer a question ─────────────────────────────────────────
/** passage :: question = answer / wrong / wrong :: where the answer is */
function story(rows: string, tip: string): (r: R) => PathProblem {
  const list = rows.trim().split("\n").map((line) => { const [passage, q, why] = line.split(" :: ").map((s) => s.trim()); const [question, rest] = q.split(" = "); const [a, ...wrong] = rest.split(" / ").map((s) => s.trim()); return { passage, question, a, wrong, why }; });
  return (r) => { const s = pick(r, list); return { kind: "choice", passage: s.passage, display: s.question, say: "Read the story yourself. Then answer the question.", answer: s.a, choices: mix(r, s.a, s.wrong), steps: [tip, `Listen to the story. ${s.passage}`, s.why] }; };
}

const FITS = "Read this, then tap the word that fits.";

export const READING_PATH: PathSkill[] = [
  // ── First grade ───────────────────────────────────────────────────────────
  skill("r1", 1, "Short vowel sounds", "I can hear the middle sound", hear("cat cot cut | bag beg big bug | pan pen pin | hat hit hot hut | bad bed bud | cap cup cop | fan fin fun | ham him hum | lag leg log | map mop | net nut not | pat pet pit pot | ran run | sat set sit | tan ten tin | rag rug | dig dug dog | lip lap", "The middle letter makes the sound that changes.")),
  skill("r2", 1, "Two sounds at the start", "I can hear two sounds at the start", hear("stop top shop | clap lap flap | frog fog log | grin gin win | snap nap slap | trip rip tip | black back slack | crab cab grab | drum dumb plum | flag lag drag | plan pan clan | skip sip slip | spin pin skin | swim whim slim | brick rick trick | glad lad sad | press dress mess | step stem pep", "Some words start with two sounds close together, like s and t in star.")),
  skill("r3", 1, "Two letters, one sound", "I can read sh, ch, th and wh", hear("ship chip whip | shop chop hop | wish with witch | math mash match | chin thin shin | then when ten | dish ditch did | bath bash batch | cash catch cat | shed said chess | much mush muck | rich wish rip | think chink sink | path patch pass", "S h says sh. C h says ch. T h says th. W h says w.")),
  skill("r4", 1, "Silent e", "I can read words with a silent e", hear("cap cape | tap tape | kit kite | hop hope | cub cube | pin pine | mad made | not note | hug huge | rid ride | plan plane | can cane | bit bite | rob robe | tub tube | hid hide | man mane | cut cute", "An e at the end is quiet. It makes the other vowel say its name.")),
  skill("r5", 1, "Vowel pairs", "I can read ai, ay, ee, ea and oa", hear("rain ran run | seed said sad | boat bat but | feet fat fit | play plea ploy | team tame tim | coat cat cut | mail mall mill | sheep ship shop | road rod red | bean ban bin | paint pant pint | goat got get | tray tree true | wheel while well | leaf loaf laugh | toad toed tad | train tree tan", "When two vowels go together, you often hear the first one say its name.")),
  skill("r6", 1, "Vowels with r", "I can read ar, or and er", hear("car core cure | farm form firm | star stir store | barn born burn | bird bard bored | hard heard | port part pert | shark shirk short | cart court curt | her hair hire | yard yarn | fork fern | corn cone | park pork perk", "An r changes the vowel before it: ar as in arm, or as in storm, er as in sister.")),
  skill("r7", 1, "Rhyming", "I can find words that rhyme", ask(`What rhymes with cake? = lake / cook / kite
What rhymes with star? = car / stir / stop
What rhymes with bed? = red / bad / bee
What rhymes with moon? = spoon / man / moss
What rhymes with light? = night / late / lift
What rhymes with tree? = bee / try / true
What rhymes with frog? = log / from / fan
What rhymes with rain? = train / ran / ring
What rhymes with bell? = shell / ball / belt
What rhymes with king? = sing / kind / sink
What rhymes with book? = look / back / boot
What rhymes with house? = mouse / hose / horse
What rhymes with goat? = boat / gate / got
What rhymes with nest? = best / next / net`, "Tap the word that rhymes.", "Words rhyme when they end with the same sound.", (q, a) => `${q.replace("What rhymes with ", "").replace("?", "")} and ${a} end with the same sound.`)),
  skill("r8", 1, "Finishing a sentence", "I can read a sentence", ask(`The fish can ___. = swim / sing / sit
I put my socks on my ___. = feet / fish / fun
We sleep at ___. = night / nine / nice
The sun is very ___. = hot / hat / hop
She drank a cup of ___. = milk / mitt / mud
The bird sat in its ___. = nest / next / net
He can kick the ___. = ball / bell / bill
I use a key to open the ___. = door / deer / down
The ice is ___. = cold / corn / call
We read a good ___. = book / back / beak
The baby is ___ in her bed. = asleep / apple / after
A bee can ___. = sting / string / stand
Please ___ the door when you leave. = close / clown / cloud
The rabbit has long ___. = ears / eggs / ends`, FITS, "Read the whole sentence first. Then ask what makes sense.")),
  skill("r9", 1, "Short stories", "I can read a short story", story(`Max has a red kite. The wind is strong. The kite goes up, up, up! :: What is red? = the kite / the wind / the sky :: The story says Max has a red kite.
Nan has a pet hen. The hen sits on six eggs. Soon there are six chicks. :: How many eggs are there? = six / two / ten :: The story says the hen sits on six eggs.
It is wet out. Pam puts on her boots. She jumps in the mud. :: What does Pam jump in? = the mud / the bed / the snow :: The story says she jumps in the mud.
Dad and Jay bake a cake. Jay mixes. Dad puts it in the hot oven. :: Who mixes? = Jay / Dad / Mom :: The story says Jay mixes.
A little frog sat on a log. A bug went by. Snap! No more bug. :: What did the frog eat? = the bug / the log / a fish :: The bug went by, then snap! The frog ate it.
Tess lost her hat. She looked in the box. She looked on the bed. It was on her head! :: Where was the hat? = on her head / in the box / on the bed :: The last line says it was on her head.
Bo is a big dog. He is scared of the cat. The cat is small! :: Who is scared? = Bo / the cat / the man :: The story says Bo is scared of the cat.
The bus is late. Kim waits and waits. At last, here it comes! :: What is Kim waiting for? = the bus / the rain / a train :: The story says the bus is late and Kim waits.
Ann has a seed. She puts it in the dirt. She gives it water. Now it is a plant. :: What did Ann give the seed? = water / milk / a hat :: The story says she gives it water.
Tom and Lee race. Tom runs fast. Lee runs faster. Lee wins! :: Who wins? = Lee / Tom / no one :: Lee runs faster, so Lee wins.`, "Go back and look. The answer is in the story.")),
  // ── Second grade ──────────────────────────────────────────────────────────
  skill("r10", 2, "Sounds like ow and oy", "I can read ou, ow, oi and oy", hear("cow coy coo | boy bay buy | town tone ton | loud lied load | coin cone corn | house hose hoist | point pant pint | toy tow two | mouth moth myth | join June Jane | brown brawn bone | noise nose nice | round rind rained | voice vice vase | shout shot sheet | soil soul sail", "O u and o w can say ow, like in now. O i and o y say oy, like in joy.")),
  skill("r11", 2, "Word endings", "I can pick the right ending", ask(`Yesterday we ___ to the park. = walked / walk / walking
She is ___ a letter now. = writing / wrote / writes
Two ___ sat on the fence. = birds / bird / birding
He ___ his lunch every day. = eats / eating / eat
Last night it ___. = rained / rains / raining
The cat is ___ the string. = chasing / chase / chased
I have three ___ to pack. = boxes / box / boxed
They ___ the ball and it broke a pot. = kicked / kicking / kicks
Right now, Mom is ___ dinner. = cooking / cooked / cook
A week ago, I ___ my room. = cleaned / clean / cleaning
The baby ___ when she is hungry. = cries / cry / crying
We saw many ___ in the yard. = foxes / fox / foxing`, FITS, "Look for clue words. Yesterday means it already happened. Now means it is still happening.")),
  skill("r12", 2, "Two words in one", "I can build a bigger word", ask(`rain + ___ is something you wear in a storm. = coat / fish / cup
sun + ___ is a tall yellow plant. = flower / burn / box
cup + ___ is a small sweet treat. = cake / board / ball
tooth + ___ helps you clean your teeth. = brush / time / fairy
snow + ___ is made from three big balls. = man / day / ing
butter + ___ has pretty wings. = fly / milk / nut
bed + ___ is where you sleep. = room / bug / time
foot + ___ is a game with a brown ball. = ball / print / step
star + ___ lives in the sea. = fish / light / dust
back + ___ holds your school books. = pack / yard / ward
fire + ___ puts out a fire. = fighter / place / wood
pan + ___ is a round, flat breakfast. = cake / try / da`, "Read this, then tap the word that finishes the big word.", "Put the two little words together and say them fast.", (q, a) => `${q.split(" + ")[0]} and ${a} make ${q.split(" + ")[0]}${a}.`)),
  skill("r13", 2, "Opposites", "I can find the opposite", ask(`What is the opposite of empty? = full / open / small
What is the opposite of early? = late / soon / first
What is the opposite of loud? = quiet / noisy / long
What is the opposite of strong? = weak / big / week
What is the opposite of above? = below / over / behind
What is the opposite of remember? = forget / think / know
What is the opposite of rough? = smooth / hard / tough
What is the opposite of begin? = end / start / bend
What is the opposite of deep? = shallow / dark / wide
What is the opposite of brave? = afraid / bold / kind
What is the opposite of buy? = sell / pay / bye
What is the opposite of push? = pull / press / shove`, "Tap the opposite.", "Opposites are as different as they can be, like hot and cold.", (q, a) => `The opposite of ${q.replace("What is the opposite of ", "").replace("?", "")} is ${a}.`)),
  skill("r14", 2, "Short forms", "I can read words like can't", ask(`What does can't mean? = cannot / can it / could
What does I'm mean? = I am / I will / I have
What does they're mean? = they are / they were / their
What does don't mean? = do not / did not / does not
What does we'll mean? = we will / we were / well
What does it's mean? = it is / it was / its own
What does isn't mean? = is not / is it / was not
What does you've mean? = you have / you are / you will
What does wasn't mean? = was not / were not / was it
What does she'd like mean? = she would like / she will like / she did like
What does let's mean? = let us / let is / lets go
What does won't mean? = will not / want to / was not`, "Tap what it means.", "The little mark shows that some letters were left out.", (q, a) => `${q.replace("What does ", "").replace(" mean?", "")} is a short way to say ${a}.`)),
  skill("r15", 2, "Working out a new word", "I can work out a new word", ask(`The giant elephant could not fit in the van. Giant means = very big / very sad / very fast
Mia was exhausted after the long race, so she took a nap. Exhausted means = very tired / very hungry / very proud
The path was so narrow that we had to walk in a line. Narrow means = not wide / not long / not safe
The puppy was timid and hid behind the chair. Timid means = shy / loud / wet
Be careful! That glass is fragile. Fragile means = easy to break / hard to see / full of water
We were famished, so we ate two plates each. Famished means = very hungry / very late / very cold
The old barn was enormous. Ten trucks could fit inside. Enormous means = huge / empty / red
He was furious when his game was broken. Furious means = very angry / very quiet / very lucky
The desert is arid. It almost never rains. Arid means = dry / green / windy
Ana giggled at the silly clown. Giggled means = laughed / ran / cried
The coach praised Leo for playing well. Praised means = said good things about / yelled at / forgot
The lake was frigid, so nobody would swim. Frigid means = very cold / very deep / very clean`, "Read this, then tap what the word means.", "Look at the words around it. They give you a clue.", (q, a) => `${q.match(/(\w+) means$/)?.[1] ?? "It"} means ${a}.`)),
  skill("r16", 2, "Who, where and why", "I can answer who, where and why", story(`Rosa packed a lunch and a map. She and her uncle drove to the hills. They hiked until they found a waterfall. :: What did they find? = a waterfall / a map / a cave :: The last sentence says they found a waterfall.
Ben wanted to buy a gift for his sister. He had only two dollars. So he painted her a picture. :: Why did Ben paint a picture? = He did not have much money / His sister asked for it / He was in art class :: He had only two dollars, so he made a gift.
The power went out during dinner. Dad lit candles. We told stories until bedtime. :: Why did Dad light candles? = The lights went out / It was a birthday / He was cold :: The power went out, so they needed light.
Every fall, the geese fly south. It is warmer there, and they can find food. In spring they come back. :: Where do the geese go in fall? = south / north / nowhere :: The first sentence says they fly south.
Kai left his bike in the rain. The chain got rusty. Now he keeps it in the garage. :: Why does Kai keep the bike in the garage now? = To keep it dry / To hide it / To paint it :: Rain made the chain rusty, so he keeps it dry.
Grandma's soup was too salty. She added water and more carrots. Then it tasted just right. :: What was wrong with the soup? = It was too salty / It was cold / It was burned :: The first sentence says it was too salty.
A tiny turtle crawled out of the sand. It hurried to the sea. The waves carried it away. :: Where did the turtle go? = to the sea / to the grass / to a nest :: It hurried to the sea.
Lena could not reach the top shelf. Her tall brother got the book for her. :: Why did her brother help? = She was too short to reach / She was asleep / She did not like books :: She could not reach, and he is tall.
Our class grew beans. Some sat in the sun and some sat in a closet. The ones in the closet turned yellow. :: What did the closet beans need? = light / paint / a friend :: The beans in the sun were fine. The closet had no light.
Omar heard a tiny meow under the porch. He put out some milk and waited. A gray kitten crept out. :: How did Omar get the kitten out? = He put out milk / He called its name / He used a rope :: He put out milk and waited.`, "Look back at the story. Find the sentence that tells you.")),
  // ── Third grade ───────────────────────────────────────────────────────────
  skill("r17", 3, "Word beginnings", "I can use un, re, dis and pre", ask(`I will ___ my shoes before I take them off. = untie / retie / pretie
The movie was so good that we will ___ it. = rewatch / unwatch / prewatch
Please ___ the oven before you bake. = preheat / unheat / disheat
Magic made the rabbit ___. = disappear / reappearing / unappear
The sign was wrong, so she had to ___ it. = rewrite / unwrite / diswrite
He was ___ because he lost his dog. = unhappy / rehappy / dishappy
They argue because they ___. = disagree / reagree / preagree
The box is locked. Can you ___ it? = unlock / relock / dislock
Fill the bottle again. That means ___ it. = refill / unfill / prefill
It is ___ to push in line. = unfair / refair / prefair
I ___ peas, so I gave mine away. = dislike / relike / unlike
We took a ___ before we started the unit. = pretest / untest / distest`, FITS, "Un and dis mean not, or the opposite. Re means again. Pre means before.")),
  skill("r18", 3, "Word endings with meaning", "I can use ful, less, er and ly", ask(`Someone full of care is ___. = careful / careless / carely
A person who teaches is a ___. = teacher / teachful / teachless
She sang in a soft way. She sang ___. = softly / softer / softful
A night with no clouds is ___. = cloudless / cloudful / cloudly
Someone full of hope is ___. = hopeful / hopeless / hoper
A person who bakes is a ___. = baker / bakeful / bakely
He ran in a quick way. He ran ___. = quickly / quicker / quickless
A dog with no home is ___. = homeless / homeful / homely
A tool that helps a lot is ___. = helpful / helpless / helper
A joke that means no harm is ___. = harmless / harmful / harmly
A person who paints is a ___. = painter / paintful / paintless
A baby that cannot stop moving is ___. = restless / restful / restly`, FITS, "Ful means full of. Less means without. Er can mean a person who does it. Ly tells how.")),
  skill("r19", 3, "Words that sound the same", "I can pick the right spelling", ask(`I can ___ the birds singing. = hear / here
We are going over ___. = there / their / they're
She ate the ___ pie. = whole / hole
The wind ___ my hat off. = blew / blue
They forgot ___ coats. = their / there / they're
He has ___ dogs. = two / to / too
Put your coat over ___. = here / hear
I ___ the answer. = know / no
The ___ shines at noon. = sun / son
May I have a ___ of cake? = piece / peace
___ going to be late! = You're / Your
We ___ the race by one step. = won / one
I would like to come ___. = too / two / to
The deer ran through the ___. = wood / would`, "Read this, then tap the right spelling.", "These words sound the same but mean different things. Think about the meaning.")),
  skill("r20", 3, "Words that mean the same", "I can find a word that means the same", ask(`Which word means almost the same as begin? = start / finish / wait
Which word means almost the same as glad? = happy / sad / mad
Which word means almost the same as repair? = fix / break / lose
Which word means almost the same as reply? = answer / ask / listen
Which word means almost the same as swift? = fast / slow / heavy
Which word means almost the same as shout? = yell / whisper / hum
Which word means almost the same as gather? = collect / drop / spill
Which word means almost the same as simple? = easy / hard / long
Which word means almost the same as damp? = wet / dry / warm
Which word means almost the same as leap? = jump / fall / crawl
Which word means almost the same as gift? = present / store / wish
Which word means almost the same as entire? = whole / part / empty`, "Tap the word that means almost the same.", "Try both words in the same sentence. If it still means the same thing, that is it.", (q, a) => `${q.replace("Which word means almost the same as ", "").replace("?", "")} and ${a} mean almost the same thing.`)),
  skill("r21", 3, "The main idea", "I can find the main idea", story(`Bats help people in many ways. They eat bugs that harm crops. They spread seeds that grow into trees. Some even help flowers make fruit. :: What is this mostly about? = How bats help us / What bugs eat / How to grow fruit :: Every sentence tells one more way that bats help.
You can make a rainbow at home. Fill a glass with water. Set it in a sunny window. Hold white paper behind it and look for the colors. :: What is this mostly about? = Making a rainbow at home / Why windows are sunny / How to paint :: The steps are all for making a rainbow.
Camels are made for the desert. Long lashes keep sand out of their eyes. Wide feet keep them from sinking. They can go days without water. :: What is this mostly about? = How camels fit the desert / Why sand is hot / How to ride a camel :: Each sentence shows something that helps a camel in the desert.
Long ago, mail went by horse. Then it went by train. Now a letter can fly across the world in a day. :: What is this mostly about? = How mail has changed / Why horses are fast / How to write a letter :: It tells about mail then and mail now.
Bread needs time. First you mix it. Then it has to rise. Then it bakes. If you rush, it will be flat and hard. :: What is this mostly about? = Good bread takes time / Bread is cheap / Ovens are hot :: The first sentence says it, and the rest explain why.
An octopus is a clever animal. It can open jars. It can hide by changing color. One even learned to sneak out of its tank! :: What is this mostly about? = How clever octopuses are / What is in a jar / How to build a tank :: Every example shows the octopus being clever.
Our town had no place to play. Neighbors cleaned an empty lot. They planted grass and built swings. Now kids play there every day. :: What is this mostly about? = Neighbors made a park / Swings are fun / Grass is green :: All of it tells how the neighbors made a place to play.
Trees do quiet work. They clean the air. They give shade. Their roots hold the soil when it rains hard. :: What is this mostly about? = What trees do for us / How rain falls / Why roots are long :: Each sentence is one more thing that trees do.
Astronauts float in space, so daily life is different. They sleep in bags tied to a wall. They drink from pouches, not cups. Even crumbs can cause trouble! :: What is this mostly about? = Daily life in space / How to become an astronaut / Why crumbs are small :: The first sentence says daily life is different, and the rest show how.`, "Ask what all the sentences are about together, not just one of them.")),
  skill("r22", 3, "Reading between the lines", "I can work out what the story doesn't say", story(`Jada put on her coat, hat and mittens. She grabbed her sled and ran outside. :: What is the weather like? = snowy and cold / hot and dry / rainy :: Mittens and a sled go with snow.
Marcus kept looking at the clock. He tapped his foot. His cousins should have been here an hour ago. :: How does Marcus feel? = worried and impatient / sleepy / bored with his cousins :: He watches the clock and taps his foot because they are late.
The plates were empty and everyone held their tummies. "Who made this?" asked Dad. Nia smiled. :: Who made the food? = Nia / Dad / no one :: Nia smiled when Dad asked who made it.
Sam's shoes were by the door, covered in sand. His towel was still wet. :: Where had Sam been? = the beach / school / the library :: Sand and a wet towel are clues for the beach.
The crowd stood up and cheered. Ella bowed, holding her violin. :: What did Ella just do? = played music on stage / won a race / told a joke :: She is holding a violin and bowing to a crowd.
Theo read the same page three times. He rubbed his eyes and yawned. :: Why did he read it three times? = He was tired / He loved the page / The book had one page :: Rubbing eyes and yawning mean he is tired.
Muddy paw prints crossed the clean kitchen floor. Rex hid under the table. :: What happened? = Rex ran in with muddy feet / Someone painted the floor / Rex cleaned the kitchen :: The paw prints are muddy, and Rex is hiding.
Grandpa put on his glasses and opened the old box. He looked at each photo for a long time and smiled. :: How does Grandpa feel? = He enjoys the memories / He is angry / He is in a hurry :: He takes his time and smiles at the photos.
The seats were full of people with popcorn. The lights went down. :: Where are they? = at the movies / at the dentist / on a bus :: Popcorn and lights going down are clues for a movie.
Ivy checked her backpack twice. She laid out her best outfit and could not fall asleep. :: What is tomorrow, most likely? = the first day of school / a lazy Saturday / yesterday :: A backpack and best clothes are clues for the first day of school.`, "Put the clues together with what you already know.")),
  // ── Fourth grade ──────────────────────────────────────────────────────────
  skill("r23", 4, "One word, two meanings", "I can tell which meaning fits", ask(`The bat flew out of the cave at night. Here, bat means = an animal / something to hit a ball with / to swing
We sat on the bank and fished. Here, bank means = the side of a river / a place for money / to save up
Please park the car by the tree. Here, park means = to stop and leave a car / a place to play / a big yard
The band will play at noon. Here, band means = people who make music / a rubber loop / a stripe
Her watch stopped at three. Here, watch means = a small clock you wear / to look at / to guard
There is a spring in this mattress. Here, spring means = a metal coil / a season / to jump
The duck to your left is asleep. Here, duck means = a bird / to bend down fast / a kind of cloth
He made a speech at the wedding and raised a toast. Here, toast means = kind words with a drink / cooked bread / to make warm
The leaves turn red in the fall. Here, fall means = a season / to drop / a trip
I can't bear to see it break. Here, bear means = to stand something / a big animal / to carry a child
Turn on the light so I can see. Here, light means = a lamp / not heavy / a pale color
The nail on my thumb broke. Here, nail means = the hard part of a finger / a metal pin / to hammer`, "Read this, then tap the meaning that fits.", "Put each meaning into the sentence. Only one of them makes sense.", (_q, a) => `In this sentence it means ${a}.`)),
  skill("r24", 4, "Sayings", "I can work out what a saying means", ask(`"It's raining cats and dogs" means = it is raining hard / pets are falling / it is sunny
"Piece of cake" means = very easy / a dessert / very messy
"Hold your horses" means = wait a minute / ride away / feed the horses
"Under the weather" means = feeling sick / standing in rain / feeling lucky
"Break the ice" means = help people start talking / drop a glass / go skating
"Hit the books" means = study hard / throw a book / read for fun
"Spill the beans" means = tell a secret / make a mess / cook dinner
"As busy as a bee" means = working hard / flying around / making honey
"Cost an arm and a leg" means = be very expensive / hurt a lot / be on sale
"On cloud nine" means = very happy / very high up / very sleepy
"Bite off more than you can chew" means = take on too much / eat too fast / need a dentist
"Let the cat out of the bag" means = tell a secret by accident / free a pet / go shopping`, "Read this, then tap what it really means.", "The words don't mean exactly what they say. Think about when people say it.", (q, a) => `${q.replace(" means", "")} means ${a}.`)),
  skill("r25", 4, "Word roots", "I can use word roots", ask(`Tele means far. A telescope helps you = see things far away / hear your heart / write faster
Aqua means water. An aquarium holds = fish in water / birds / old books
Bi means two. A bicycle has = two wheels / two riders / two bells
Tri means three. A triangle has = three sides / three colors / two corners
Bio means life. Biology is the study of = living things / rocks / numbers
Geo means earth. Geology is the study of = the earth and its rocks / the stars / animals
Micro means small. A microscope helps you see = tiny things / far things / hidden doors
Port means carry. Something portable is = easy to carry / near a door / very heavy
Graph means write. An autograph is = a name someone wrote / a car / a drawing of a car
Oct means eight. An octopus has = eight arms / eight eyes / six legs
Aud means hear. If a sound is audible, you can = hear it / see it / touch it
Vis means see. If something is visible, you can = see it / hear it / taste it`, "Read this, then tap the best answer.", "Use what the first sentence tells you about the word part.", (_q, a) => `The word part gives it away: ${a}.`)),
  skill("r26", 4, "Longer passages", "I can use proof from what I read", story(`Honeybees do a dance to give directions. When a bee finds flowers, she flies home and wiggles in a line. The line points the way. The longer she wiggles, the farther the flowers are. :: What does a long wiggle tell the other bees? = The flowers are far away / The flowers are red / Danger is near :: The last sentence says a longer wiggle means the flowers are farther.
In 1908, Matthew Henson and Robert Peary set out again for the North Pole. Henson spoke the language of the Inuit guides, built the sleds and could fix almost anything. Peary said he could not get along without him. :: Why was Henson so important to the trip? = He had many skills the team needed / He paid for the ship / He drew the maps in school :: The passage lists his skills, and Peary said he needed him.
The library had a rule: no food. But when the river rose and people lost their homes, Mrs. Ortiz opened the doors, made soup and set out blankets. :: Why did Mrs. Ortiz break the rule? = People needed help more than the rule / She forgot the rule / She was hungry :: People had lost their homes, so helping mattered more.
Glass comes from sand. When sand gets hot enough, it melts and turns clear. Workers shape it while it is soft. Once it cools, it is hard and can break. :: When do workers shape glass? = while it is hot and soft / after it cools / before it melts :: The passage says they shape it while it is soft.
Nadia planted her tomatoes in the shade so they would stay cool. By August her plants were thin. Her neighbor's, in full sun, were covered with fruit. Next year, Nadia chose a new spot. :: What spot did she most likely choose? = a sunny one / a shadier one / inside a closet :: The plants in full sun did better, so she learned from that.
Mount Everest grows a tiny bit each year. Two huge pieces of the earth push against each other there. With nowhere else to go, the rock is squeezed up. :: Why does the mountain grow? = Pieces of the earth push together / Snow piles up / Climbers add rocks :: The passage says two huge pieces push and the rock is squeezed up.
Before the big game, Coach gave the ball to Andre, who had missed every shot at practice. "You kept shooting," she said. "That is what I need." :: What does the coach value most? = not giving up / perfect shots / being tall :: He missed, but he kept shooting. That is what she needed.
A chameleon does not change color just to hide. Often it is showing how it feels. A calm one may be green. An angry one may turn bright yellow or red. :: What might a bright red chameleon be? = angry / asleep / calm :: The passage says an angry one may turn bright yellow or red.
The first pencils had no erasers. People rubbed out mistakes with bread! Then someone tried a piece of rubber and it worked much better. :: Why did people switch to rubber? = It worked better than bread / Bread cost too much / Pencils got longer :: The last sentence says rubber worked much better.`, "Find the sentence that proves it.")),
];
