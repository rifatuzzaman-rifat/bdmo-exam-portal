# BdMO exam portal

A website for exam day. The main address opens a landing page that links to the three working pages:

| Page | Who uses it | What it does |
|---|---|---|
| `index.html` | Everyone | Landing page with links to the other three. |
| `seat.html` | Students | Category and roll number give the room, time and venue. Bangla first, with an English switch. |
| `help.html` | Volunteers at the gate | Type a roll, see the room. The clock and the exam times choose the categories. `help.html?at=13:30` shows how it behaves at that time, for training. |
| `report.html` | Volunteers | Seats, Sent, Returned and Present for each room, with notes. |
| `admin.html` | Control room | Everything a volunteer can do, plus live counts, conflicts, seat plan, printing, CSV and backup files. |

Every page works without internet after it has been opened once on that phone.
Counts are saved on the phone first, then sent when there is internet.

**This repository is public. Never put student names, phone numbers or access codes in it.**

## Set up (once)

### 1. Create the Firebase project
1. In the [Firebase console](https://console.firebase.google.com), create a project. The free Spark plan is enough.
2. **Security > Authentication > Sign-in method**: turn on **Anonymous**.
3. **Databases & Storage > Firestore**: create a database. Standard edition, location `asia-southeast1`, production mode.
4. On the project home page, add a **Web** app and copy the `firebaseConfig` values into `config.js`:

   ```js
   export const firebaseConfig = {
     apiKey: "...",
     authDomain: "...",
     projectId: "...",
     appId: "..."
   };
   ```

### 2. Paste the security rules
In Firestore, open **Rules**, replace everything with the contents of [`firestore.rules`](firestore.rules), and press **Publish**.

### 3. Set the two access codes
In Firestore, open **Data** and press **Start collection**:
- Collection ID: `private`
- Document ID: `codes`
- Field `volunteer`, type string: the code for volunteers
- Field `control`, type string: a different code for the control room

Each code needs at least 8 characters. Use something hard to guess. Changing a code here signs out everyone who used the old one.

### 4. Turn on the website
In the GitHub repository: **Settings > Pages > Deploy from a branch > main > / (root) > Save**.
The address is `https://rifatuzzaman-rifat.github.io/bdmo-exam-portal/`.

## Before each exam

1. Open `admin.html` and enter your name and the control room code.
2. **Rooms & times**: set the event and times, and open the seat plan file.
   - CSV with `Room, Location, Category, From, To, Seats`, or
   - CSV with `Room, Category, Roll` and one student on each line, or
   - the JSON format used in March 2026 (see `tests/plan-2026.json`).
3. Press **Save plan**.
4. Press **Save student file**, then replace `data.json` in this repository with it. Students see the new plan within about 10 minutes.
5. Rehearse, then press **Start fresh** so the real exam starts from zero. Do step 4 again.
6. Ask everyone to open their page once on good internet, until it says it is ready to work offline.
7. Print the blank room sheets as a paper backup.

A roll range such as 114462-539856 does not say how many students sit there, so add the seat numbers.
Ranges in different categories overlap, so a student who picks the wrong category can be shown a wrong room.
A list with every roll number makes that check much stronger.

## If the internet fails
Volunteers keep counting. If a phone stays unsent, they press **Send counts as a file**, by Bluetooth or any app, and the control room opens it under **Print & files**.

## How counts are joined
Each number remembers which earlier edits it replaced. If two people change the same number without seeing each other's change, both values are kept and the control room chooses. Old copies cannot reopen a settled conflict.

- Used = Sent − Returned
- Unaccounted = Sent − Returned − Present
- The total adds the size of each room's difference, so +2 and −2 do not cancel.

## Handover
Volunteers bring papers to the control room twice for every exam. Under **Handover**, the control room opens the room and counts them again.

1. **Extra questions**, about 20 minutes after the start. The number should equal **Returned**.
2. **Answer scripts**, after the exam. The number should equal **Present**.

- The page opens on the round and exam that fit the time. Both can be changed by hand.
- The volunteer's number stays hidden until the control room types its own, so the two counts are independent.
- The two counts are stored apart. A recount never changes the volunteer's number, and a difference stays visible until one side is corrected.
- Each round keeps who brought the papers, who counted them and when.
- **Handover lists** under **Print & files** prints both rounds for signing. The master CSV and room sheets include them too.

## Who is working
The control room sees each volunteer's name, the room they have open, and when their phone was last seen. Phones report when they open or leave a room and every five minutes, so "last seen" can lag by a few minutes. Seat helper phones are not listed, because that page has no sign-in.

This needs the rules in `firestore.rules` to be published. With older rules, everything else works as before.

## The control room can do a volunteer's work
People who do both jobs need only `admin.html` and the control room code. The **Room report** tab has everything a volunteer has: choose a room, enter counts, add notes, ask for help, print the room sheet and open the seat helper. They appear in **Who is working** while they have a room open.

The volunteer code opens only the volunteer page.

## Two pages in one browser
The control room and the room report keep separate sign-ins. Each asks for its own code once, and both can stay open side by side.

## Help requests
A volunteer presses **Ask for help** and picks what they need or writes a message. The control room sees it at the top of every tab, with a sound that repeats every 30 seconds until someone marks it seen. They can reply, say help is on the way, and mark it resolved.

- A request made without internet says **Not sent** until it really reaches the server, then goes by itself.
- The control room page must stay open. Click anywhere on it once, because browsers block sound until then.
- Volunteers see the answer only while their page is open. The site cannot send a notification to a locked phone.

## Free limits
Firestore's free plan allows 50,000 reads and 20,000 writes a day. Volunteers only listen to the room they have open, and students never use the database. If the limit is reached, the site keeps working from the phone and files.

## For developers
```
npm install
npm run stamp        # after changing any site file, so phones pick up the update
npm test             # logic
npm run test:rules   # access rules, needs Java 25
npm run test:e2e     # whole site in Chromium with the Firebase emulators, needs Playwright
npm run build:firebase   # rebuilds vendor/firebase.js after a firebase upgrade
```
`data.json` and `config.js` can be edited on GitHub without running anything.
