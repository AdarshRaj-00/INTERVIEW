# Interview Copilot

A lightweight, client-side web application designed to help candidates practice and review for interviews using real-time speech-to-text matching. 

Speak a question, and the app matches it locally in real-time to display the corresponding answer card and read it aloud using Text-to-Speech.

## Key Features

- **Voice Accent Toggles**: Built-in accent selector (supporting English India, US, and UK pronunciation) to optimize speech-to-text transcription clarity.
- **Fuzzy Token Matching**: Uses a client-side NLP matching helper (custom token overlap + Levenshtein distance) to find the closest matching question in the database, even if spoken slightly differently.
- **Preloaded Tracks**: 
  - **Technical Track**: ~3,900 question variations covering Core Java, MERN stack (MongoDB, Express, React, Node.js), SQL, DBMS, Git, Postman, and project architecture.
  - **Sales / HR Track**: ~1,400 behavioral, case-based, and sales scenario variations written in a highly conversational, conversational style.
- **Personalized Q&A Parser**: Drop in a study guide PDF/TXT or paste raw text (formatted as Q: / A:) to instantly parse and override the matching index.
- **Privacy First**: No external APIs or servers. All speech processing, data parsing, and text matching happen directly in the browser.

## How to Run Locally

Since this is a static frontend application, you do not need to install databases or configure servers:

1. Clone this repository.
2. Open `index.html` directly in Google Chrome or Microsoft Edge (which provide native Web Speech API support).
3. Click **Initialize Q&A Matching Database**.
4. Select your track, click **Start Listening Mode**, and begin asking questions.

## Project Structure

- `index.html` - Minimal, responsive interface layout.
- `style.css` - Custom styling theme.
- `app.js` - Micro-controller logic handling SpeechRecognition events, fuzzy token matching, and DOM state updates.
- `questions_technical.js` - Preloaded compiled array of technical voice-matching records.
- `questions_sales.js` - Preloaded compiled array of sales/HR scenario records.
