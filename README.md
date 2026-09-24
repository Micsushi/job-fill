# Job Fill 2.1.3

Job Fill is a chrome extension that autofills fields properly
on tedious job sites such as workday, icims, etc. 

[Download](https://chromewebstore.google.com/detail/job-app-filler/gdballabidaicjchgomokfmalodbkeoc)

### Features:

- Open source.
- User's data isn't sent _anywhere_.

## Quickstart

To get started, clone the repo, install the packages and run webpack.

```bash
git clone https://github.com/Micsushi/job-fill.git
cd job-fill
npm i
npm start
```

This will create a **dist** folder in the project root.

Install the extension locally by going to your chrome extensions page by pasting **chrome://extensions/** in your address bar
and clicking the **Load unpacked** button on the top left of the page, choosing the **dist**
folder in the package and hitting ok.

To update an existing unpacked installation, rebuild `dist`, then use that
extension's circular **Reload** arrow on **chrome://extensions/**. Do not remove
the extension to update it: removal can delete answers in `chrome.storage.local`.
Reload the application tab afterward so it uses the rebuilt content script.

On any HTTP(S) form, right-click and choose **Fill page with Job Fill** to
activate its field controls and fill supported fields. This works even when the
site is not recognized as a job board. The popup's **Fill page** button uses the
same manual action. On unrecognized forms, unlabeled fields and fields without a
reliable saved match stay blank; unsupported controls still need manual entry.
Neither action submits the form.

Enable **Auto-fill all supported fields on recognized job pages** in the popup
to fill each discovered field automatically. This opt-in mode replaces existing
field values with saved answers; the manual **Fill page** action continues to
preserve existing entries.

Common yes/no screening questions have built-in defaults and do not need a
saved answer for every employer: adult/18-or-older and work authorization are
**Yes**; current/former employee, related-company family affiliation, and
employee referral are **No**. A matching answer you explicitly save takes
priority over these defaults.

## Transfer your saved setup

The popup's **Export** button downloads one JSON backup containing every saved
answer plus the default resume and cover letter. Keep this file private: it can
contain personal information and document contents, and it is intentionally
excluded from Git.

To use the same setup on another computer:

1. Clone this repository and run the Quickstart steps above.
2. Open `chrome://extensions/`, enable **Developer mode**, choose **Load
   unpacked**, and select the generated `dist` folder.
3. Open Job Fill from the browser toolbar, choose **Import**, and select the
   exported `job_fill_backup_YYYY-MM-DD.json` file.
4. Keep **Merge (Recommended)** selected to preserve anything already saved on
   that computer, then choose **Confirm Import**.
5. Open a job application, choose **Fill page**, and review every field before
   submitting it.

Use **Replace Entire Database** only when the imported backup should replace all
answers and default documents already stored on that browser profile. Older
answer-only exports remain importable; they do not remove existing documents.

![how to load unpacked](https://github.com/berellevy/job_app_filler/blob/main/docs/load_unpacked.gif)

## Verify local changes

After installing dependencies, these commands finish instead of leaving a watcher:

```sh
node --test tests/fill-race.cjs tests/matching.cjs
node node_modules/typescript/bin/tsc --noEmit
node node_modules/webpack/bin/webpack.js --config webpack.prod.js
```

`npm start` and `npm run build` both watch for changes. The Node tests exercise
real modules with synthetic storage and controlled promises, including failed
writes, matching, delayed fills, and manual-edit preservation. See
[`tests/README.md`](tests/README.md) for the loaded-extension fixtures and their
remaining limits. Typechecking and bundling do not prove browser behavior.

For an extension check, load this checkout's `dist` in a fresh dedicated Chrome
profile and use synthetic form data. Activate the pinned toolbar action on that
form, then check fill, clear, manual edits, and a newly added repeating section.
Verify the installed extension identity and permission result. Opening the popup
programmatically does not prove the toolbar's `activeTab` permission grant.
Keep personal saved answers and real application submission outside this check.

## Project layout

Because autofilling fields isn't always simple, the project structure is a bit complicated.

**Note:** Because I want to release this project already, I've posted a [video](https://youtu.be/mXEDv9PpdGs) explaining the more complex topics.

### Sandboxing

The extension consists of a content script and an injected script.
The content script injects the injected script and communicates with storage.
The injected script handles all interactions with the webpage and renders the per-fieldd guis.
This is because the content script has very limited access to the webpage and is sandboxed from
any custom js on the webpage, which is needed to fill React controled form fields.

On the other hand, the script injected in the page is has no access to the extensions context,
which is necessary to store saved responses.

The solution to this lies in the fact that the extension context can listen for events dispatched
on the DOM by the page and vice versa. To take advantage of that, the code contains a 'server'
instantiated in the context script that can recieve 'requests' from a 'client' instantiated in
the injected script. The client recieves a 'response' to each 'request', mimicking classic web requests.

### Main Logic

The main logic lives mostly in the injected script and is broken into two main parts;
The `FormField` class and a `React` app which are attached to each fillable input.

#### FormField

The `FormField` class contains all the logic to discover inputs on a page and fill them.
This structure is ported from a python/selenium project [site_applier](https://github.com/berellevy/site_applier).
This includes form field discovery, answer lookup, answer filling and saving current values as an answer.

For a complete description of every field [see here](https://docs.google.com/spreadsheets/d/1DwpJbDmqmOngjBXQNKXoQaExnx4sHvrND0GoHctqoiQ/edit?usp=drive_link).

#### Form Field Discovery

The `BaseFormInput` has a static method called `autoDiscover` which references a static property called `XPATH`. Each subclass needs to override `XPATH` and then call `autoDiscover` to automatically register any fields that match that `XPATH`.
Since fields are grouped by site, the formFields directory will have a separate subdirectory for each website, which will have an index.js with an autoDiscover 
method that collects all the fields.

When is autoDiscover called? Upon loading the extension, a MutationObserver starts watching for any time elements are added or removed from the dom. Every time, we scan the dom for new fields and register them.
This way, we can register fields that are added to the dom in response to a user action.

See [video](https://youtu.be/mXEDv9PpdGs)

#### Answer Lookup

Answers are correlated with fields by a path containing, in this order, page, section, field type and field name.
Answers are then stored in the extension's localstorage in an object nested in that structure.

Path: see [video](https://youtu.be/mXEDv9PpdGs)

#### Answer Filling

Each field usually requuires it's own field filling logic. Workday, for example, 
is a React site with controlled form fields. To fill a field, you have to find the 
correct method which updates the fields state. For example, for text fields it's onChange, but for text fields that have frontend validation, it's onBlur.

#### Saving Current Values as an answer.

When you want to save or update an answer, the simple way is to take the current value and save it. this works well for text fields, because the current answer can be the exact same format as stored answer. For single dropdowns, however, you need to store more that one answer, in case the current dropdown doesn't have your stored 
answer. Then you need a different method which has not yet been implemented.

#### React App

A small `React` app is attached to each fillable filed on the job app site to provide a ui.
This app recieves it's instance of the `FormField` class as a prop.

#### Design

Utilising Material UI. This project is very open to design suggestions on every topic, including the logo.

### Shared Resources

The context script has access to extension APIs that the injected script doesn't, so if the injected
script imports something from the content script directly it can break. Shared resources need to be
broken out into a separate file which can be imported by both the content script and the injected script.

## Versioning

major.site.field.fix

- major: Initial release, and nothing else for now.
- site: Increment each time a site is completed
- field: Increment each time fields are added.
- fix: Fixes
  Version 1.0.2

## Contributing

Contributors are welcome!


## Roadmap

This is a rough outlook of what's to come. For more specifics, see issues.

### Milestones
* Complete functionality for workday job applications.
* Add startswith matching for answers
* add UI for advanced answer saving
* Complete functionality for icims job applications.
* Profiles for for tailored inputs.


## Changelog 

See CHANGELOG.md
