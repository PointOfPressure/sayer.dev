// Last Bus. An original short story for sayer.pages.dev/fiction.
// Compile with: node tools/fiction/build-story.mjs <path to inkjs>
// Writes assets/data/fiction/last-bus.json, which the page loads.

VAR ticket = false
VAR noticed = 0
VAR asked_pengelly = false
VAR asked_boy = false
VAR asked_man = false
VAR has_coat = false
VAR bell_rung = false

-> shelter

=== shelter ===
# chapter: The shelter
The train you meant to catch left Mallow Cove at ten past nine. You know this because the man in the ticket office told you, twice, in the voice people keep for tourists and the bereaved.

So it is the bus. The last one goes at eleven, from the shelter on the front, and it is ten to.

The tide is out. The harbour smells of diesel and something older. A gull stands on the bin and looks at you as if you owe it money.

The timetable in the shelter has been scratched until most of it is gone. What is left says: <i>57. Mallow Cove, Harbour. Then Exeter, eventually.</i> Someone has added the word eventually in biro. It looks like it has been there a long time.

* [Read the rest of the timetable]
    You lean in. Under the scratches the stops are printed in a small, patient typeface. Fore Street. The Lifeboat. Saint Anne's Steps. Cobb Lane. Halfway House. Exeter, Paris Street.
    You have walked down Fore Street today. You have never heard of the others, which is not strange; you are not from here.
    At the very bottom, so small you nearly miss it: <i>This service does not run on the night of the eleventh.</i>
    You check your phone. It is the tenth. For another ten minutes.
    ~ noticed += 1
    -> shelter_wait
* [Sit down and wait]
    -> shelter_wait
* [Ring someone]
    You ring your sister. It goes straight to the message, the one she recorded at a party, with somebody laughing behind her. You do not leave one. There is nothing to say yet except that you are at a bus stop, and nobody has ever wanted to hear that.
    -> shelter_wait

= shelter_wait
The bus comes round the corner by the chip shop at exactly eleven. It is green and cream, older than it ought to be, and very clean. The destination board says EXETER in the kind of capitals that were chosen by a committee.

The doors fold open with a sigh, like a man lowering himself into a chair.

* [Get on]
    -> boarding
* [Let it go and walk instead]
    You stand there. The driver does not look at you. The doors stay open for longer than doors usually do.
    It is twelve miles to Exeter. You have the wrong shoes.
    ** [Get on after all]
        -> boarding
    ** [Walk]
        -> walk_from_start

=== boarding ===
# chapter: The 57
The driver is a broad man in a grey jacket with a badge that says nothing. Not a name, not a number. Just a small square of metal where those things would go.

* [Ask for a single to Exeter]
    "Single to Exeter, please."
    He looks at you for the first time. His eyes are pale, the colour of the sea in a photograph that has been left in a window.
    He tears a ticket from a roll on a machine that should be in a museum. It is thin, pink, and says <i>MALLOW COVE TO EXETER. ADULT. ONE JOURNEY ONLY.</i> He does not ask for money. When you hold out your card he closes your fingers round the ticket instead, quite gently.
    ~ ticket = true
* [Tap your card on the reader]
    There is a reader by the door. It has a hand-written sign taped over it: OUT OF ORDER SINCE. The rest of the sign is missing.
    You tap your card on it anyway. Nothing happens. The driver waits, then nods you through, as though this has satisfied something.
* [Just sit down]
    You walk past him. He does not stop you. You feel, faintly, that you have been let off something, and that you will hear about it later.

- There are three other people on the bus.

An old woman near the front with a tartan shopping trolley, the lid strapped down with a belt.

A boy of about fifteen halfway back, in a school blazer, at eleven at night, looking out of the window at nothing.

And at the very back, a man holding a coat across his knees. The coat is wet. It is not raining.

The bus pulls away. The chip shop slides past. The sign says PENROSE'S, FRIED FISH, EST. 1931.

-> on_the_bus

=== on_the_bus ===
{ asked_pengelly && asked_boy && asked_man: -> fore_street }
{ on_the_bus > 1: The bus hums along the coast road. Outside, the sea keeps its own counsel. }

* [Sit near the old woman]
    -> pengelly
* [Sit across from the boy]
    -> boy
* [Go to the back, near the man with the coat]
    -> man
+ [Look out of the window]
    -> window
+ {on_the_bus > 1} [Sit where you are and let it go by]
    -> fore_street

=== window ===
{ window:
- 1:
    The window shows you the coast road, then the sea wall, then the lights of the harbour going small behind you.
    Then the chip shop. PENROSE'S, FRIED FISH, EST. 1931.
    You turn and look back. There it is behind you as well, getting smaller. Two of them, then. One coming, one going. You decide that is a chain, and that it is the sort of thing chains do.
    ~ noticed += 1
- 2:
    The chip shop again. Same lights. Same man behind the counter, shaking the same basket.
    You count the cars parked outside. Four. A red one has a dent in its door shaped like a question somebody did not finish.
- else:
    You do not look this time. You have seen enough chip shops for one night.
}
-> on_the_bus

=== pengelly ===
~ asked_pengelly = true
The old woman smiles as you sit down, the smile of someone who has been waiting a while for somebody to sit there.

"You're not from here," she says. It is not a question. "You've got the face. Like you're expecting something to be open."

* ["Is it far to Exeter?"]
    "Depends," she says. "Depends what you've got with you." She pats the trolley. "I've got everything. Took me years."
* ["What's in the trolley?"]
    "Shopping," she says, firmly, and that is that.
    After a moment she adds: "You don't throw things away. That's the mistake people make. You keep them, and you keep them dry."
- "Mrs Pengelly," she says, holding out a hand. It is very cold. "I'd stay on to the end, if I were you. It's warm at the end. They've got the fires going."

* ["What's at the end?"]
    "Everyone," she says. "Well. Nearly everyone. Some of them get off at the Steps. More fool them."
* [Say nothing]
    She does not seem to mind. She looks ahead, at the back of the driver's head, the way you would look at a clock.

- The trolley creaks. Something inside it shifts, and there is a faint sound, very like the sea in a shell.
-> on_the_bus

=== boy ===
~ asked_boy = true
The boy has a name sewn into the collar of his blazer. You can read it from here: D. HOSKIN. The badge on the pocket is a ship on a wave, with a motto in Latin underneath that has worn away to the first word. <i>Semper.</i>

"You're on the wrong bus," he says, without looking round.

* ["This goes to Exeter."]
    "Says it does." He shrugs. "I've been on it since the fire drill. Hasn't got there yet."
    ** ["What fire drill?"]
        "At school." He finally looks at you. His face is young and very tired. "They said get out and go to the bus. So I did. Nobody else came."
        He pulls at a loose thread on his cuff.
        "It's fine. Somebody'll come."
        ~ noticed += 1
    ** [Leave it]
        You leave it. He goes back to the window.
* ["How do you know?"]
    "You keep checking your phone. Nobody on here checks their phone."
    You look at it. The clock says 22:59. It has said that since the shelter.
    ~ noticed += 1

- "If you want to get off," he says, "you have to ring at the right one. Not the Steps. Everyone thinks it's the Steps."
* ["Which one, then?"]
    "The one you know," he says. "One that's real for you. Not one off the board." He nods at the little printed list above the window, the stops in their patient typeface. "Those are for them."
* ["Why don't you get off?"]
    "I don't know any," he says. "I've only ever been to school and back."
- -> on_the_bus

=== man ===
~ asked_man = true
The man with the coat is younger than you thought. Forty, maybe. Fisherman's hands. The coat on his knees is a heavy wool one, too big for him, and it drips steadily onto the floor and the drips run forward under the seats towards the driver, which is the wrong way for a bus going uphill.

"It's not mine," he says, when he sees you looking. "I'm holding it for someone."

* ["Who?"]
    "My brother. He went in after the boat. Gave me this to hold first, so it wouldn't get wet." He looks down at it. "I've not done very well."
    He laughs, a short sound, like something knocked against a hull.
* ["Do you want me to hold it for a bit?"]
    He looks at you for a long time.
    "Would you?"
    The coat is heavy, far heavier than wool should be, and cold right through. It smells of salt and engine oil and, under that, pipe tobacco. There is something in the pocket, small and hard.
    ~ has_coat = true
    ** [Look in the pocket]
        A brass button, and a bus ticket. Pink, thin, torn from a roll. <i>MALLOW COVE TO EXETER. ADULT. ONE JOURNEY ONLY.</i> It is dated, in faded purple ink, the eleventh of November 1953.
        ~ noticed += 1
    ** [Leave the pocket alone]
        You leave it. Some pockets are none of your business.
- "Don't get off at the Steps," he says. "I did, once. You go down them and they just keep going."
-> on_the_bus

=== fore_street ===
# chapter: Fore Street
The bus turns up Fore Street, which you walked down this afternoon. It was all gift shops then: fudge, driftwood with words painted on it, a shop that sold only things shaped like lighthouses.

It is not gift shops now. It is a butcher with sawdust on the floor, a draper, a wireless shop with one set lit up in the window, and every one of them is open, with the lights on and nobody inside.

The bus stops outside the wireless shop. A young woman gets on with a pram. She does not pay either. She sits across the aisle from you and rocks the pram with one hand, gently, without looking into it.

* [Look into the pram]
    You lean, just a little. The pram is full of folded blankets, very neat, and on top of them a rattle, a christening mug, and a small pair of knitted boots, the wool gone stiff with salt.
    She sees you looking. "He's at his nan's," she says. "I'm going to fetch him."
    You do not ask where his nan lives. You have a feeling it is at the end.
    ~ noticed += 1
* [Offer her your seat by the window]
    "Do you want the window?"
    She smiles. It changes her whole face. "No, you're all right. I know what's out there." She rocks the pram. "Seen it every night."
* [Listen to the wireless in the shop window]
    The doors are still open, and you can just hear it: a man reading the shipping forecast in a voice like a well-made table. Lundy, Fastnet, Irish Sea. Southwest gale eight to storm ten. Rain later. Poor, becoming very poor.
    Then, very calmly, he reads it again. Exactly the same.
    ~ noticed += 1

- The doors close. The bus goes on up the hill, past the war memorial. There are wreaths on it, fresh ones, and a single new name cut into the stone so recently that the letters are still pale.

-> first_stop

=== first_stop ===
# chapter: The Lifeboat
The bus slows. Outside there is a stop you do not remember passing on the way in. A white building with a slipway. A board, freshly painted: ROYAL NATIONAL LIFEBOAT INSTITUTION. MALLOW COVE STATION. And underneath, a list of names in gold leaf. The last few have been added in a hurry.

Nobody gets on. Nobody gets off. The doors open anyway, and the cold comes in, and the sound of the sea, much closer than it should be.

{ has_coat: The coat on your knees gets heavier. Water runs from its hem in a thin, steady line towards the door. }

* [Read the names on the board]
    Too far to read properly. You catch one near the bottom: <i>R. Hoskin, 1953.</i>
    { asked_boy: You think of the name in the blazer collar. D. Hoskin. You do not turn round to look at him. }
    ~ noticed += 1
* [Look at the driver]
    The driver is watching you in his mirror. When your eyes meet he looks back at the road, quite slowly, as if he has all the time there is.
- The doors close. The bus moves on.
-> steps

=== steps ===
# chapter: Saint Anne's Steps
The road climbs. Then it does not so much descend as give up, and you are going down a long hill through a dark that has trees in it, and then you are at Saint Anne's Steps.

The Steps go down from the road between two walls. There is a lamp at the top. You cannot see a lamp at the bottom. You cannot see a bottom.

The bus stops. Someone rings the bell, though nobody has moved.

* [Get off here]
    -> off_at_steps
* [Stay on]
    You stay on. { asked_pengelly: Mrs Pengelly gives a little nod, as though you have passed something. }
    -> cobb_lane
* [Ask the driver where this is]
    "Where is this?"
    "Saint Anne's Steps," he says. His voice is surprisingly ordinary. A Devon voice, slow, not unkind. "Lot of people get off here. Don't know why. There's nothing at the bottom."
    "What's at the bottom?"
    "I just said."
    ** [Get off anyway]
        -> off_at_steps
    ** [Stay on]
        -> cobb_lane

=== off_at_steps ===
# chapter: The Steps
You step down into the road. The doors close behind you without a sound. The bus waits, the way a dog waits at a gate, and then it goes.

The lamp at the top of the Steps hums.

* [Go down the Steps]
    You go down. The walls are wet. The steps are worn in the middle by a great many feet, all going the same way.
    You count them because it is something to do. At three hundred you stop counting.
    At some point the walls end and there is only the dark, and the sound of water, and the steps, which have become very smooth.
    You think: the man with the coat said this. You go down them and they just keep going.
    You think: I should have listened.
    You keep going down. It is the kind of thing that is easier to keep doing than to stop.
    -> ending_steps
* [Walk back along the road instead]
    -> walk_from_steps

=== cobb_lane ===
# chapter: Cobb Lane
After the Steps the bus is quieter. { asked_boy: The boy has fallen asleep against the glass, his mouth a little open, his blazer pulled round him. } { asked_man && not has_coat: The man at the back holds his brother's coat and looks at the floor. } { has_coat: The coat on your knees is very heavy now, and you notice you have stopped feeling the cold of it, which seems worse. }

The bus goes along Cobb Lane. It is a lane like the lanes you came down this afternoon in a taxi: high hedges, a strip of grass up the middle, gateways you see for a second and then don't.

Then a gateway you do know.

A five-bar gate, the top bar painted blue, a red plastic bucket hung on the post. You saw it this afternoon from the taxi. The driver said, That's where they sell the eggs, and you said, Oh, nice, which is the sort of thing you say.

It is real. It is the only thing on this road you have seen with your own eyes.

* { ticket } [Ring the bell]
    ~ bell_rung = true
    -> ring_at_gate
* { not ticket } [Ring the bell]
    You reach for the bell. You press it. It makes no sound. The driver does not look round.
    You remember the card reader. OUT OF ORDER SINCE.
    ** [Go and ask the driver for a ticket, now]
        You walk up the swaying aisle. "A ticket, please. To here. To that gate."
        He looks at you in the mirror. Then he tears one off the roll. <i>MALLOW COVE TO COBB LANE. ADULT. ONE JOURNEY ONLY.</i> He closes your fingers round it.
        ~ ticket = true
        "You're cutting it fine," he says.
        *** [Ring the bell]
            ~ bell_rung = true
            -> ring_at_gate
    ** [Sit back down]
        The gate goes by. The blue bar. The red bucket. Then hedge again.
        -> halfway
* [Let it go by]
    The gate goes by. The blue bar. The red bucket. Then hedge again.
    -> halfway

=== ring_at_gate ===
The bell rings, a proper bell, a small brass sound like a shop door.

The bus stops by the gate.

{ asked_pengelly: Mrs Pengelly says, "Oh," quite softly, as though somebody has trodden on her foot and apologised. }
{ asked_boy: The boy wakes up and looks at you, and then at the gate, and you see him look at it hard, the way you would try to remember a phone number. }

{ has_coat:
    -> coat_choice
- else:
    -> getting_off
}

= coat_choice
The coat is on your knees. It is so heavy now that you are not sure you can stand up under it.

* [Give the coat back to the man]
    You carry it to the back. It takes both arms. He takes it from you and settles it across his knees again, and the water starts to run once more.
    "Thank you," he says. "It was nice to have a rest."
    ~ has_coat = false
    -> getting_off
* [Take the coat with you]
    You get up. It is like standing up with the sea in your arms.
    "Leave it," says the man at the back, very quietly. "Please. It's not yours to carry."
    ** [Leave it on the seat]
        You leave it on the seat. Water pools under it at once.
        ~ has_coat = false
        -> getting_off
    ** [Keep hold of it]
        -> ending_coat

= getting_off
You step down. The air smells of cut grass and cows and, very faintly, of chips.

The doors close. The driver lifts one hand from the wheel, the smallest wave a man can give, and the bus goes on up Cobb Lane.

-> ending_home

=== halfway ===
# chapter: Halfway House
The bus comes out of the lanes onto a wide road with no other traffic on it. There is a pub on the corner called the Halfway House, lit up and full, and the people in the windows are all dressed for a wedding that happened a long time ago.

The bus does not stop. It does not need to. You understand, without being able to say how, that everyone on it has already been to that wedding.

{ noticed >= 4: You have noticed too much now to pretend you have not. The ticket. The chip shop. The names on the board. The phone that says 22:59. }

* [Go and stand by the driver]
    -> driver_end
* [Sit back and see where it goes]
    -> terminus

=== driver_end ===
You stand at the front, holding the pole, the way you were told not to as a child.

"I want to get off," you say.

"You had your stop," says the driver. He says it kindly. "Back there. With the bucket."

{ ticket:
    "I've got a ticket."
    He glances at it. "So you have." He sighs. "All right. I'll do you a favour. Next request stop's the depot, and you'll not want that. But I'll slow down at the top of the hill. If you're going, you go."
    * [Go]
        He slows. The doors open on to a dark hillside and a cold, sweet wind. You jump.
        You land badly in long wet grass and roll, and when you look up the bus is a set of red lights going over the brow of the hill, and then it is not even that.
        -> ending_hill
    * [Stay]
        "No," you say. "I'll see it out."
        He nods, as if that is the answer he expected, and the doors stay shut.
        -> terminus
- else:
    "I didn't pay," you say.
    "No," he agrees. "You didn't."
    He does not slow down.
    -> terminus
}

=== terminus ===
# chapter: Exeter, eventually
The bus goes on for a long time. Long enough that you stop checking. Long enough that the phone in your pocket stops being something you think of as yours.

When it stops, it is in a depot, a big brick shed with a glass roof, and through the glass roof you can see water, a very long way up, with light coming through it green and slow.

There is a fire going in an iron stove. There are benches. There are a great many people, all of them sitting quietly, and all of them dry.

{ asked_pengelly: Mrs Pengelly unbuckles the belt on her trolley and lifts the lid. It is full to the top with seawater, perfectly still, and in it you can see the harbour at Mallow Cove, very small, lit up, with the tide coming in. "Told you," she says. "You keep things dry." }
{ asked_boy: The boy gets off and stands in the doorway, looking at all the faces, one after the other. Then a man gets up from a bench near the stove, a man with fisherman's hands, and the boy walks to him and does not run, because you do not run in a depot. }

-> ending_terminus

=== walk_from_start ===
# chapter: On foot
You let the bus go. The doors sigh shut. It pulls away, green and cream, and goes round the bend past the chip shop, and the chip shop's lights go out the moment it has gone.

You walk. Up Fore Street, past the closed shops, past the war memorial with its fresh wreaths, out onto the road inland.

It is very dark and very quiet, and you are on your own, and you find you do not mind that as much as you thought you would.

-> walk_on

=== walk_from_steps ===
# chapter: On foot
You turn your back on the Steps and walk along the road the way the bus went. The lamp at the top of the Steps hums behind you for a long time. Then it stops humming, and you do not look round to see whether it has gone out or whether you have simply gone far enough.

-> walk_on

=== walk_on ===
A mile out of town there is a telephone box at the side of the road. Red, the old kind, with a little crown on top. The light inside is on. As you come level with it, it rings.

* [Answer it]
    You open the door. It smells of old cigarettes and rain. You pick up the receiver, which is heavier than you expect.
    There is no voice. Only a sound like wind over water, and under it, very faint, a bell: a small brass sound, like a shop door. Then a click, and the dialling tone.
    On the shelf under the phone, somebody has left a pink bus ticket. <i>MALLOW COVE TO EXETER. ADULT. ONE JOURNEY ONLY.</i> You leave it where it is.
    ~ noticed += 1
* [Keep walking]
    You keep walking. It rings eleven times behind you, then stops. You do not count them on purpose. They just get counted.
* [Wait to see if it stops]
    You stand and watch it ring. On the eleventh ring it stops, and the light inside goes out, and the box is just a shape against the hedge, the way it probably always was.
- The road goes on between the hedges. Your shoes are as wrong as you thought.

At some point a car comes the other way, a real car with real headlights, and slows, and a woman leans out and asks if you are all right. You say you missed the bus. She says, What bus? There's no bus out here at night. Not since they stopped the 57.

* ["When did they stop it?"]
    She thinks. "Oh, years ago. After the flood. My mum used to say it still went round, on the anniversary." She laughs. "Do you want a lift or not?"
    ~ noticed += 1
* ["Could you give me a lift?"]
    "Go on, then."
- -> ending_walk

=== ending_home ===
# chapter: Cobb Lane, after midnight
# ending: Home
The bucket on the post is full of eggs and there is an honesty box with a padlock that does not lock. You put a pound in it, because it seems important to pay for something.

Your phone buzzes. Then buzzes again. Then cannot stop buzzing: messages, missed calls, your sister twice, a voicemail.

The clock says 00:04. The eleventh.

You walk to the farmhouse and knock, and a light comes on upstairs, and a woman in a dressing gown says, "Oh, love. Did you miss the train?"

You say yes. It is easier than the truth, and it is also true.

{ ticket: Later, in the spare room, you find the ticket still in your hand. The pink has gone out of it. In the morning it is just a piece of paper, and by the afternoon you cannot find it at all. }

-> END

=== ending_steps ===
# ending: The Steps
Nobody in Mallow Cove reports you missing, because nobody in Mallow Cove knew you were there.

Your sister rings for a week. Then she rings the police, who find your phone on the top step at Saint Anne's, face up, still showing 22:59.

Some nights, at the top of Saint Anne's Steps, the lamp hums.

-> END

=== ending_coat ===
# ending: The coat
You step down into the lane with the coat in your arms. The doors close. The bus goes.

The coat does not get lighter. You stand by the gate with the blue bar and the red bucket and you hold it, because you said you would, and because you do not know how to put it down.

In the morning the farmer finds you there, still standing, soaked through though it has not rained, holding nothing at all.

He gets you inside and gives you tea, and you drink it, and it tastes of salt.

-> END

=== ending_hill ===
# ending: The hill
You walk down the hill towards a glow that turns out to be Exeter, and you get there at dawn, with grass in your hair, and sit in the bus station on Paris Street until the first bus of the day pulls in. It is a normal bus. It has a card reader that works.

You do not get on it. You get a taxi to the station, and the train you meant to catch yesterday, and you sit by the window and do not look out of it at all.

-> END

=== ending_terminus ===
# ending: The depot
You get off last. The driver waits until you are down the steps, then turns off the engine. The quiet is enormous.

Somebody shifts along a bench to make room. It is warm by the stove. Nobody asks where you have come from, because it is obvious, and nobody asks where you are going, because it is here.

The driver hangs his grey jacket on a hook by the door. Under it, on his shirt, there is a name badge after all. You are too far away to read it.

You sit. You find that you are very tired, and very dry, and that you do not mind.

-> END

=== ending_walk ===
# ending: The lift
She drives you all the way to Exeter, because it is late and she cannot sleep anyway. She talks about her mother, and the flood of 1953, and the bus that went into the harbour with everybody on it, and how they put up a stone to them by the lifeboat station.

At the station she says, "You get home, now," and you say you will.

{ noticed >= 3: On the train you look through your phone, meaning to find out about the 57. The last picture in it is one you do not remember taking: the shelter on the front at Mallow Cove, a sheet of scratched perspex, and reflected in it a green and cream bus with its doors open, waiting, as if it has all the time there is. }
{ noticed < 3: On the train you sleep, and do not dream of anything, and are grateful. }

-> END
