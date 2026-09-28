# Section illustrations

SVG files you put here become the opening artwork on lesson PDF sections.

The folder is empty by default and that is a normal state — the PDFs render
exactly as they do without it.

## Where the files come from

**You download them. FlowAgent never does.**

[unDraw](https://undraw.co/illustrations) is free for commercial use, modified,
with no attribution required — but its licence excludes "automated and
non-automated ways to link, embed, scrape, search or download the assets" and
prohibits distributing them "in packs or otherwise". A script in this repository
that fetched a curated set would be both the scraping and the redistribution, so
there is no fetcher in the codebase and there should never be one.

Downloading illustrations yourself from the site and using them in your own
product is exactly what the licence permits. That is the path this folder
serves.

Other sources work too, with the same rule: you choose the file, you check its
licence. SVGRepo in particular aggregates collections under several different
licences — CC0, MIT, and some requiring attribution — so what is true of one
file there is not true of the next.

**Do not commit files here to a public repository** unless you have confirmed
that the licence of each one allows redistribution. unDraw's does not.
`.gitignore` in this folder keeps them local by default.

## Naming, which is how they get matched

There are two ways to aim a file, and the first is exact.

### 1. By section — `section-<slug>.svg`

Every section of a lesson PDF has a stable slug. Name a file after one and it
goes there, whatever the heading currently reads:

| File | Section |
|---|---|
| `section-teaches.svg` | What this lesson teaches |
| `section-lesson.svg` | The lesson |
| `section-ideas.svg` | How the ideas connect |
| `section-examples.svg` | Worked examples |
| `section-practice.svg` | Putting it to work |
| `section-recap.svg` | Recap, and check yourself |
| `section-answers.svg` | Answer key |

Fill in all seven and every section carries artwork. Fill in one and only that
one does. There is no cap: whether seven pictures read as landmarks or as
wallpaper depends on the pictures, so it is your call, made by how many files
you put here.

Slugs rather than headings on purpose — a heading is prose and will be
reworded, and every filename chosen for the old wording would quietly stop
matching.

### 2. By subject

A file is otherwise chosen by its own filename. `data-validation.svg` is used for a
section whose text mentions both "data" and "validation"; every word in the name
has to appear, so a longer, more descriptive name is a more precise match and a
vaguer one matches more loosely.

Words shorter than three letters are ignored, so `a-b-c.svg` matches nothing.

Good:

    audit-cycle.svg
    provider-roster.svg
    data-validation.svg
    infrastructure.svg

Useless:

    undraw_re_5tjy.svg      (matches nothing — rename it)
    image1.svg              (matches nothing useful)

A subject-named file is matched against each section's own title and lede, and
— for the opening section only — against the lesson and course titles. That
last restriction matters: the lesson title appears in every section's text, so
without it a file named after the subject would claim all seven.

If nothing matches, the section gets no illustration. That is deliberate: an
unrelated picture beside a lesson is worse than none, because a reader will try
to read meaning into it.

A `section-` file always wins over a keyword match, and each file is used at
most once per document.

## What happens to the file

- Recoloured: unDraw's accent `#6c63ff` is swapped for FlowAgent's violet.
  Files that do not use that colour come through as they are.
- Sized by height, keeping their own aspect ratio.
- Placed as a section opener only — never beside a term, a number or a claim.
  The figures that carry meaning are derived from the lesson itself.

## What is refused

- Anything over 400KB — at that size it is a traced photograph, and it will
  bloat a PDF nobody is studying the artwork in.
- Any file containing a `<script>`, an inline event handler, or a link to a
  remote resource. Refused outright rather than stripped: a file with one of
  those in it is not the kind of file this was meant to take.

## Picking them up

The folder is read once when the daemon starts. Restart it after adding files.
