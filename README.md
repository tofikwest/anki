# Anki+ - Spaced Repetition Learning App

## Features
- 📚 **Deck Management**: Organize cards into different decks/subjects
- 🏷️ **Tagging System**: Tag cards for better organization and filtering
- 🧠 **Smart Scheduling**: SM-2 inspired algorithm for optimal review timing
- 📊 **Progress Tracking**: Monitor your learning progress with statistics
- 💾 **Local Storage**: All data persists locally in your browser
- 📤 **Import/Export**: JSON-based data exchange
- 🎨 **Modern UI**: Clean, responsive design with TailwindCSS
- 🔄 **Study Modes**: Dedicated study and editing interfaces

## Getting Started

### Prerequisites

- Node.js (version 14 or higher)
- npm or yarn package manager

## Usage

### Creating Your First Deck

1. Click the "New Deck" button in the sidebar
2. Enter a name for your deck
3. Start adding cards with questions, answers, explanations, and tags

### Study Mode

1. Select a deck from the sidebar
2. Click "Study" to enter study mode
3. Review cards and grade your performance:
   - **Again** (0): Forgot completely
   - **Hard** (1): Difficult to remember
   - **Good** (2): Remembered with some effort
   - **Easy** (3): Remembered easily

### Card Management

- **Add Cards**: Use the editor panel to create new cards
- **Edit Cards**: Click on any card in the editor to modify it
- **Tags**: Add multiple tags separated by commas
- **Hints**: Add helpful hints to assist with learning

### Import/Export

- **Export**: Download your data as JSON for backup
- **Import**: Upload JSON files to restore or merge data
- **Merge vs Replace**: Choose whether to merge with existing data or replace it

## Data Structure

The app stores data locally in your browser's localStorage. The data structure includes:

- **Decks**: Collections of cards organized by subject
- **Cards**: Individual learning items with questions, answers, explanations, hints, and tags
- **Statistics**: Performance tracking including ease factor, intervals, and review counts

## Scheduling Algorithm

The app uses an SM-2 inspired algorithm that:
- Adjusts review intervals based on your performance
- Prioritizes cards with more errors
- Optimizes long-term retention through spaced repetition

## Browser Support

This app works in all modern browsers that support:
- ES6+ JavaScript features
- LocalStorage API
- Modern CSS features

## Contributing

This is a single-file React application designed for simplicity. The main component is located in `src/Anki.jsx`.

## License

This project is open source. Feel free to modify and distribute according to your needs.

## Troubleshooting

### Data Loss Prevention
- Regular exports are recommended as a backup
- Data is stored locally and will persist between browser sessions
- Clearing browser data will remove all cards and decks

### Performance
- The app is optimized for thousands of cards
- Large imports may take a few seconds to process
- Consider splitting very large decks for better organization

### Browser Compatibility
- Enable JavaScript in your browser
- Ensure localStorage is not disabled
- For best experience, use a modern browser (Chrome, Firefox, Safari, Edge)

# Data shapes
Deck: { id, name, createdAt }
Card: {
  id, deckId, question, answer, explanation, hints: [string], tags: [string],
  stats: {
    ease: number,            // starting 2.5..2.6
    interval: number,        // days (integer)
    repetitions: number,     // consecutive correct reps (SM2 term)
    lastReviewed: number,    // ts ms
    nextDue: number,         // ts ms at start of day
    lapses: number,          // wrong answers count
    totalReviews: number,
    correctStreak: number,
    wrongStreak: number,
    new: boolean             // not reviewed yet
  }
}