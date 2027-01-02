# BdMO exam portal

A website for exam day. The main address opens a home page for students. The pages are:

| Page | Who uses it | What it does |
|---|---|---|
| `index.html` | Everyone | Home page for students: the way to the seat finder and the exam times. The ☰ menu has Team login. |
| `team.html` | Volunteers, control room | Links to the room report and the control room, away from the students' home page. |
| `seat.html` | Students, and volunteers at the gate | The username (roll number) gives the room, time and venue. The category is found by itself when the student information is online. Otherwise the person is asked for it. Bangla first, with an English switch. |
| `help.html` | Old links | The seat helper was here. It now opens the student page. |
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

Each code needs at least 8 characters. Use something hard to guess. Changing a code here signs out everyone who used the old one, and they wait for approval again.

### 4. The website
The address is `https://bdmo-exam-portal.vercel.app/`. Vercel publishes `main` by itself after every merge.
The site needs no build step, so any plain file host works. The older address, `https://rifatuzzaman-rifat.github.io/bdmo-exam-portal/`, also follows `main` while GitHub Pages is on.

Use one address for everyone. Phones keep sign-ins and unsent counts separately for each address, although counts that are sent reach the same place.

### 5. Superadmin (one time, needed)
The right code alone opens nothing, so the first control room device must be approved by a superadmin.
1. **Authentication > Sign-in method**: turn on **Email/Password**. Leave Anonymous on.
2. **Authentication > Users > Add user**: your email and a strong password you use nowhere else. Copy the **User UID** from the list.
3. **Firestore > Rules**: paste [`firestore.rules`](firestore.rules) and press **Publish**.
4. **Firestore > Data > Start collection**: Collection ID `admins`, Document ID is the User UID, one field `name` (string) with your name. Never write emails or user IDs in this public repository.
5. Open the control room sign-in and choose **Superadmin**, or open `admin.html#superadmin` directly. It leads straight to the superadmin tab.
6. For one-button publishing: **Realtime Database > Create Database**, location **United States**, **locked mode**. Then on the website, **Superadmin > Set up publishing** shows the rules to paste under **Realtime Database > Rules**.

The first superadmin adds others on the page. Only the first can add or remove them.

What it does: change codes, remove people, lock the seat plan, lock and reopen counts, message everyone, publish the plan, open an earlier backup, and read the activity log.

If a superadmin cannot sign in on the day: people who are already approved are not affected, and the control room can approve others. If nobody is approved yet, open the person's document under `members` in Firestore and set `state` to `approved`. To undo a lock by hand, open `portal/state` in Firestore and set `planLocked` to false or `frozen` to an empty string.

## Signing in and approval
The room report and the control room show nothing until a person is let in. The student page and home page stay open to everyone.

1. The person types their name and the right code. A wrong code only shows an error.
2. Their screen says **Waiting for approval** with a short number.
3. The control room, or a superadmin, sees them at the top of every tab and presses **Approve** or **Decline**. **Approve all** takes everyone waiting.
4. Their page opens by itself. From then on it also works without internet, after a reload too.

- People with the control room code wait too. Somebody already in the control room, or a superadmin, lets them in.
- Superadmins use their password and need no approval.
- Signing in and approval need internet. Approve everyone's own phone the day before.
- An approval belongs to that browser on that phone. It ends when the code changes or a superadmin removes the person. A removed person can enter the code to ask again, and waits for approval like everyone else. A phone that is offline finds out when it is online again.
- Counts not sent stay on the phone while a person waits, and go after approval.
- The limits are in `firestore.rules`, so they hold even if somebody changes the page.
- When updating from an earlier version, put the website online first and publish the rules after it. Older pages cannot sign in with the new rules.

## Assigning rooms
Under **Assign rooms**, the control room or a superadmin gives each room to one volunteer. A volunteer can have several rooms.

- A volunteer can change only their own rooms. They can open the other rooms to look. A volunteer with no room can only look.
- The control room can work in every room, assigned or not.
- When a room is assigned, moved or removed, the volunteer sees a message until they press OK. It needs the page to be open and online. If it was closed or offline, the message shows the next time.
- A volunteer must sign in and be approved before they appear in the list. A new phone or a cleared browser counts as a new person, so assign the room again.
- If a room is taken away while a phone is offline, its unsent counts stay on that phone. Assign the room back to send them, or open that phone's backup file in the control room.
- **Start fresh** keeps the assignments. **Remove all assignments** clears them for the next event.
- This needs the newest `firestore.rules`. With older rules every volunteer can change every room, as before. Put the website online first, then publish the rules, then assign rooms.

## Student information

With a student list online, the student page also shows the name, class, district and division, and finds the category from the username. Without a list, or without internet, it shows the room only.

- **Superadmin > Student information > Choose the student list**: an Excel or CSV file with `username, name, class, category_name, division, district`. Choose the districts of the regional, then press the button. The file is read on that computer and is never sent whole.
- It needs the newest publishing rules: **Superadmin > Set up publishing**, copy the rules, and paste them in Firebase under **Realtime Database > Rules**.
- Nobody can read or download the list. Somebody who guesses a username does see that one student, so press **Delete student information** when the regional is over.
- **Never put a real student list in this repository. It is public.** `tests/students-test.xlsx` has invented names only.

## Before each exam

1. Open `admin.html` and enter your name and the control room code.
2. **Rooms & times**: set the event and times, and open the seat plan file.
   - CSV with `Room, Location, Category, From, To, Seats`, or
   - CSV with `Room, Category, Roll` and one student on each line, or
   - the JSON format used in March 2026 (see `tests/plan-2026.json`).
3. Press **Save plan**.
4. **Superadmin > Publish seat plan to students**. After the first time, **Save plan** by a superadmin publishes by itself. As a spare, or if publishing is not set up, press **Save student file**, then replace `data.json` in this repository with it. Students see the new plan within about 10 minutes.
5. Rehearse, then press **Start fresh** so the real exam starts from zero. Do step 4 again.
6. Ask everyone to sign in on good internet, approve them, and let them keep the page open until it says it is ready to work offline.
7. **Assign rooms**: give every room to a volunteer.
8. Print the blank room sheets as a paper backup.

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
After an exam, volunteers bring each room's answer scripts to the control room. Under **Handover**, the control room opens the room and counts them. The number should equal **Present**.

- The page opens on the exam that fits the time. It can be changed by hand.
- The volunteer's number stays hidden until the control room types its own, so the two counts are independent.
- The two counts are stored apart. The control room's count never changes the volunteer's number, and a difference stays visible until one side is corrected.
- It keeps who brought the scripts, who counted them and when.
- **Handover list** under **Print & files** prints the result for signing. The master CSV and room sheets include it too.
- Extra questions are not counted again. The volunteer's **Returned** is enough.

## Script checking

**Script checking** in the control room follows one category at a time. Only the control room and superadmins have it.

1. **First check:** sort the scripts into 9 stacks by mark, 0 to 8, and type each stack. The total should equal the scripts received in Handover. A button puts 0 in the empty boxes.
2. **Second check:** set the cutmark. If a script's mark was corrected, **Move** takes it from one mark to another. The first numbers are kept.
3. **Rough check:** sort again by mark and arrows, and type each stack. Marks 0 to 8 without arrows are always there. **Add scripts with arrows** makes a line for any number of arrows, such as 3↑↑ or 3↓. On one script an up and a down arrow cancel out. Arrows never change a mark, so 2 with any number of up arrows still comes after 3 with any number of down arrows. Marks under the cutmark may stay empty.
4. **Winners:** a table shows how many students each mark includes, then add usernames (numbers only) as Champion, 1st Runner-up, 2nd Runner-up or Honorable Mention.

Every prize can have many winners. If a student list is online, the name, class and district show beside each username and on the printed results. A username from another category, or one that is not in the list, is pointed out, but it can still be added. Names are never saved with the winners, so print the results before you delete the student information.

When every winner is in, press **Finish** under the winners. That category is then final, and its results can be given out while the other categories are still being checked. If a winner changes later, it is not final until Finish is pressed again.

**Results report** (in Script checking and in Print & files) has one report for each category and one for all of them together: print or save as PDF, or send as a message. The winners and the marks of all categories can be saved for Excel. A category says NOT FINAL and lists why until its own scripts are in, its totals match and its winners are finished. It also warns when a lower prize has a higher mark, or when more winners than scripts have a mark.

Everything is stored in Firebase. It works offline and joins like the counts. **Winners stay closed until the newest `firestore.rules` are published**, because older rules let volunteers read every count. **Send file** leaves out script checking. **Save file** and the superadmin's backups keep everything, so do not give those to volunteers. Locking the counts also locks script checking.

## Which exam
On exam day **Live counts**, **Assign rooms** and **Room report** show only the rooms and categories of the last exam that has started. The buttons at the top choose another exam or the whole day. A choice made by hand lasts until the next exam starts. On any other day it shows the whole day. Conflicts of every exam are always shown. A search in Assign rooms or Room report looks at every room.

An assignment belongs to the room. If one room is used in both exams, the same volunteer has it both times. **Handover** has its own buttons, because it does not change while a room is open. **Print & files** prints the whole day unless one exam is chosen there, and then the paper says which. The final report and the CSV always have the whole day.

35 minutes after a start, a line lists the rooms where Returned or Present is still empty, with the volunteer's name.

## Reminders for volunteers
20 minutes after the start, a volunteer's page says which of their rooms to count, and it stays until Returned and Present are filled in. When the exam ends, it says to take the scripts to the control room. The phone buzzes and makes no sound. iPhones do not buzz.

The page must be open. A locked phone shows the reminder when the page is opened again. To practise on another day, open `report.html?at=10:25` or `admin.html?at=10:40`: the page then behaves as at that time on exam day.

## Final report
**Print & files > Final report** has attendance by category, papers and scripts that do not match, and help requests. It says NOT FINAL until everything is counted. **Send as a message** makes a short text for a chat. The room notes are only on the printed page.

## Who is working
The control room sees each volunteer's name, the room they have open, and when their phone was last seen. Phones report when they open or leave a room and every five minutes, so "last seen" can lag by a few minutes. Phones on the student page are not listed, because that page has no sign-in.

This needs the rules in `firestore.rules` to be published. With older rules, everything else works as before.

## The control room can do a volunteer's work
In the room report, the room list and the open room show only the categories of the exam that is running. Before the first exam, and on the days before, that is the first exam. The next exam takes over when it starts. The buttons above the rooms open another exam or the whole day. Two different counts always show, whichever exam is chosen.

People who do both jobs need only `admin.html` and the control room code. The **Room report** tab has everything a volunteer has: choose a room, enter counts, add notes, ask for help, print the room sheet and open the student page. They appear in **Who is working** while they have a room open.

The volunteer code opens only the volunteer page.

## Two pages in one browser
The control room and the room report keep separate sign-ins. Each asks for its own code once, and both can stay open side by side.

## Help requests
A volunteer presses **Ask for help** and picks what they need or writes a message. The control room sees it at the top of every tab, with a sound that repeats every 30 seconds until someone marks it seen. They can reply, say help is on the way, and mark it resolved.

**Everyone in the team sees every message and can reply to it**, under **Team messages** on the volunteer page. Only the control room can mark one seen, on the way or resolved. This needs the newest `firestore.rules`. With older rules a volunteer sees only their own, as before. The website and the rules can go online in any order.

- A request made without internet says **Not sent** until it really reaches the server, then goes by itself.
- The control room page must stay open. Click anywhere on it once, because browsers block sound until then.
- Volunteers see the answer only while their page is open. The site cannot send a notification to a locked phone.

## Free limits
Firestore's free plan allows 50,000 reads and 20,000 writes a day. Volunteers only listen to the room they have open, and students never use Firestore. If the limit is reached, the site keeps working from the phone and files.

## For developers
```
npm install
npm run stamp        # after changing any site file, so phones pick up the update
npm test             # logic
npm run test:rules   # access rules, needs Java 25
npm run test:e2e     # whole site in Chromium with the Firebase emulators, needs Playwright
npm run test:offline # what stays on the phone: no internet, a full phone, closing the page
npm run test:situations # what people do on exam day: Back while typing, two people in the seat plan, other ways to write a room
npm run build:firebase   # rebuilds vendor/firebase.js after a firebase upgrade
```
`data.json` and `config.js` can be edited on GitHub without running anything.

## Logos

`logo.png` (name logo), `logo-mark.png` (its blue mark), `festival.webp` (গণিত উৎসব ২০২৭, front page) and `slogan.webp` (in the footer) are small copies of the official pictures. `footer.svg` is the drawing along the bottom of the footer. `share.png` is the preview shown when the link is shared. For the next festival, replace `festival.webp` and `slogan.webp` with pictures of the same size, update `share.png`, and run `npm run stamp`.

## Guide videos

`student-guide.mp4` is on the student page and `volunteer-guide.mp4` on the volunteer page. They are public, so never show a code or a real student in them. Nothing downloads until somebody opens the video, and it needs internet. To replace one, upload a new file with the same name, 720 pixels wide and as small as possible, and change the length and size written in `seat.html`, `student.js` or `report.html`.

## Counting visits

`visits.js` counts visits to the home page and the student page with Vercel Web Analytics. Turn it on once in Vercel under Analytics, then see the numbers there. The free plan counts 50,000 page views a month and then pauses. It never charges. The team pages and the GitHub Pages address are not counted.
