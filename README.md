<table align="center"><tr><td align="center"><img src="docs/photo.webp" alt="A painting photographed crooked on a wall" width="360"><br><sub>Your photo</sub></td><td align="center"><img src="docs/straight.webp" alt="The same painting, straight and square, with the wall cut away" width="360"><br><sub>Straight. Squared did it by itself.</sub></td></tr></table>

<h1 align="center">Squared</h1>

<p align="center"><b>Crooked photo of your painting? Squared straightens it by itself.</b></p>

<p align="center"><a href="https://unfunded.ai/squared/"><b>unfunded.ai/squared</b></a> · <a href="https://unfunded.ai/squared/setup/">How to use it</a> · Phone, tablet or computer · Works offline</p>

---

Nobody can hold a phone perfectly level in front of a painting. One side comes out longer than the other, the edges lean, and there is wall all around. Fixing that by hand in a photo program takes a long time, for every single work.

**Add the photo, and the straight picture is there.** Squared finds the painting, makes the four edges straight and square, and cuts the wall away. You save it for your website, a gallery or a print.

Your photos never leave your device. No account, no watermark.

## What it does

- **By itself.** Squared finds the corners. If one is ever off, drag its dot. A magnifying glass shows it up close.
- **The true shape.** Worked out from the perspective in the photo, or exact when you type the height and width. The size is saved inside the file, for prints.
- **Frames.** Left out or kept, with one tap.
- **True color.** Switch it on, and the yellow of a lamp is out of the picture. Switch it off, and it is back to how it was.
- **Undo all changes.** Puts a photo back to how it was when you added it.
- **Many at once.** Add a whole series and save them all.
- **English or Spanish,** with 39 answers you can search.

## Use it

At [unfunded.ai/squared](https://unfunded.ai/squared/). On a phone, put it on your Home Screen and it works without internet.

Or from this folder: download it (green **Code** button, then **Download ZIP**), unzip, and double-click `Squared.html`. Everything works except the example photo, which needs a web address: run `python3 -m http.server` in this folder and open `http://localhost:8000/Squared.html`.

## What is here

Plain JavaScript. No framework, no build step, no AI service, no outside code at all.

- `squared.js` is the engine, and it also runs in Node (`require('./squared.js')`). `detect` finds the painting in a small copy of the photo: what is wall, what is not, and the biggest four-sided shape in it, or four long straight edges when the wall is not one plain surface. `refine` sharpens each side on a larger copy and tells the front of the canvas from its side and its shadow. `frame` and `around` find a frame, also behind a mat. `aspect` works out the true proportions from the perspective. `warpRows` makes the finished picture. `wallTint` reads the wall for True color.
- `squared-app.js` is the screens. `squared-es.js` is the Spanish. `squared-help.js` is the help. `squared.css` is the look. `sw.js` keeps the app's own files for offline use. Photos are never stored.
- On unfunded.ai itself, Cloudflare counts page views, without cookies, and opening Squared or saving a picture asks for one empty address (`/opened/squared`, `/count/squared-picture`), so both can be counted. Nothing about you or the photo is in it. A copy anywhere else does neither. How unfunded.ai counts: [Privacy](https://unfunded.ai/license/#privacy).

The painting in the pictures and in the example is made up, by a computer.

---

<p align="center"><a href="https://unfunded.ai/squared/"><b>unfunded.ai/squared</b></a> · <a href="https://unfunded.ai/apps/">All the apps</a> · <a href="https://unfunded.ai/journal/">Journal</a> · <a href="LICENSE">License</a></p>

<p align="center">Free for artists (PolyForm Noncommercial 1.0.0, with one added permission): use it to show and sell your own work; read it, change it, share it, just don't sell the app.<br>Made at <a href="https://unfunded.ai"><b>unfunded.ai</b></a>. Real software by one person. AI writes the code: <a href="https://unfunded.ai/about/">how it is made</a>.</p>
