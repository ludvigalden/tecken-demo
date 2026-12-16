# Open Swedish Sign Language resources

What was checked on 2026-12-12 when the alphabet and practice pages were
added, and why each resource is or is not used. Tecken embeds only
material whose licence allows copying, adapting and commercial use
(CC BY, CC BY-SA, CC0 or a free-software licence). A non-commercial (NC)
or no-derivatives (ND) licence is not enough: the demo is public, it
re-encodes every clip, and it adds captions and posters, which are
derivatives. Such resources are linked, never embedded.

Each licence below was read from the resource's own page or catalogue
record, not from memory. Where two sources disagree, both are given and
the stricter one decides.

| Resource | Licence | Used | Why |
| --- | --- | --- | --- |
| LittleGun's fingerspelling alphabet A–Ö, Wikimedia Commons | CC BY-SA 3.0 | Yes: the 29 letter clips behind `/handalfabetet`, `/fingerstavning` and the quiz | Free licence; already in `content/media` through the media pipeline, credited per clip |
| MSLink's "hej", Wikimedia Commons | CC BY 3.0 | Yes: the "hej" clip | Free licence; already in `content/` |
| Spread the Sign clips on Wikimedia Commons (annat, bil, blomma, deltid, hatt, män, original) | CC BY-SA 3.0, by permission recorded as VRT ticket 2013091910008774 | Yes: the word clips | The Commons copies carry the free licence through the VRT permission. Spread the Sign's own site says its material is for personal use, so the demo relies on the VRT permission |
| Svenskt teckenspråkslexikon (Stockholms universitet) | CC BY-NC-SA 4.0 per the SND catalogue record; older listings say CC BY-NC-SA 2.5 SE | Link only | Non-commercial; see [link-outs.md](link-outs.md) |
| STS-korpus (Stockholms universitet, via SND) | CC BY-NC-SA 4.0 or CC BY-NC 4.0 (sources disagree); download behind an SND login | No | Non-commercial either way |
| MediaPipe Hand Landmarker model (`hand_landmarker.task`, float16) | Apache-2.0 (model card, MediaPipe Hands, 2021) | Yes: committed unchanged as `apps/web/src/handshape/hand_landmarker.task` (sha256 `fbc2a300…7cde1`), for the opt-in camera practice | Free licence; runs in the browser, no data leaves the device. The model card rules out surveillance and identity recognition, which the feature does not do |
| `@mediapipe/tasks-vision` 1.3.0 (npm) | Apache-2.0 | Yes: bundled and served from this site, loaded only when the camera is started | Free licence |
| "SwedishSignLanguageAlphabet" dataset on Hugging Face | Unknown: huggingface.co was refused by this session's proxy | No | Licence not verified |
| KTH Kinect recordings of STS signs | Not stated in what could be reached | No | Licence unknown |
| CWASA / JASigning signing avatars (UEA) | Conflicting: CC BY-SA on examples, CC BY-NC-ND on the 2025 download, CC BY-ND 4.0 per a third listing | No | ND/NC, and outside the stance below |

Not reachable from the session that wrote this table, so not rechecked
there: `commons.wikimedia.org` and `upload.wikimedia.org` (more Commons
clips), `teckensprakslexikon.su.se`, `snd.se` and `huggingface.co`. The
Commons licences above are those recorded in `content/media/REUSE.toml`
when the clips were imported.

## Signing avatars

Research into synthesized signing (avatars driven by HamNoSys or
SiGML, such as JASigning and the work behind CWASA, and newer
generative models) is active. Tecken does not use it, and will not:
the project follows the WFD and WASLI statement on signing avatars,
which asks that sign language content be made by deaf signers and that
avatars not replace them. Every clip in Tecken is a recording of a
person, credited by name.

## The camera practice and its reference data

The opt-in handshape practice (`/handform`) compares the visitor's hand
with reference handshapes. `tools/handshapes` computes those references
offline from LittleGun's letter clips, with the same model the browser
runs. They are therefore a derivative of CC BY-SA 3.0 material, and they
carry that licence and credit (`REUSE.toml`).

For each letter, the tool keeps the most typical frame of the longest
hold, where the shape and the place of the hand stay still. Å, Ä and Ö
are listed in `tools/handshapes/moving.json` as letters made with a
movement, and they are not offered. That list comes from watching these
recordings frame by frame. It has not been checked against a lexicon or
by a signer. The tool also rejects any letter whose recording holds the
shape for less than 0.4 s.

The feedback is a similarity to one recorded reference, never a verdict
on correct signing. It covers the bend of each finger, the spread, the
thumb's position and a coarse orientation. It does not cover movement,
location or non-manual features.
