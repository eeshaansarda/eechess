# EeChess

A modern, real-time online chess platform built with React, TypeScript, and WebSockets.

## 🎯 Overview

EeChess is a next-generation online chess application that enables players to compete in real-time matches through a beautiful, responsive web interface. Built with modern web technologies, it provides a seamless gaming experience with instant move synchronization.

![EeChess Landing Page](images/landing.png)

## ✨ Features

- **Real-time Gameplay**: Instant move synchronization using WebSocket connections
- **Reconnection Logic**: Players can reconnect to an ongoing game if their connection drops
- **Modern UI**: Beautiful, responsive interface built with React and Tailwind CSS
- **Type Safety**: Full TypeScript implementation for better development experience
- **Chess Engine**: Powered by chess.js for accurate game logic and move validation
- **Cross-platform**: Works on desktop and mobile devices
- **Spectator Mode**: Allow users to watch ongoing games

![EeChess Game Interface](images/game.png)

## 🚀 Tech Stack

### Frontend
- **React** - Modern UI framework
- **TypeScript** - Type-safe development
- **Zustand** - State management
- **Tailwind CSS** - Utility-first CSS framework
- **React Chessboard** - Professional chess board component
- **Vite** - Fast build tool and dev server
- **Radix UI** - Accessible UI components

### Backend
- **Node.js** - JavaScript runtime
- **WebSocket (ws)** - Real-time communication
- **chess.js** - Chess game logic and validation
- **Zod** - Runtime type validation

### Architecture
- **Monorepo** - PNPM workspace for shared code
- **Shared Package** - Common types and constants

## 📦 Project Structure

```
eechess/
├── apps/
│   ├── backend/          # WebSocket server and game logic
│   └── frontend/         # React application
├── packages/
│   └── shared/           # Shared types and constants
└── pnpm-workspace.yaml   # Workspace configuration
```

## 🛠️ Getting Started

### Prerequisites

- Node.js (v18 or higher)
- PNPM (v8 or higher)

### Installation

1. **Clone the repository**
   ```bash
   git clone <repository-url>
   cd eechess
   ```

2. **Install dependencies**
   ```bash
   pnpm install
   ```

3. **Start the development servers**

   In separate terminals:

   ```bash
   # Build the shared package first (required for backend)
   cd packages/shared
   pnpm build
   
   # Build and start the backend server
   cd ../../apps/backend
   pnpm build
   pnpm start
   ```

   ```bash
   # Start the frontend development server
   cd apps/frontend
   pnpm dev
   ```

The backend accepts `PORT` (default `8080`). Set `VITE_WS_URL` for the frontend when the WebSocket server is not at `ws://localhost:8080`.

4. **Open your browser**
   - Frontend: http://localhost:5173
   - Backend WebSocket: ws://localhost:8080

## 🧠 Coach

Open `/coach` in the web app. Enter your Lichess and/or chess.com username, import your games, and the Coach finds your mistakes with Stockfish 19 (lite, single-threaded, in a Web Worker) and drills them back to you as daily puzzles, scheduled with ts-fsrs. A position counts as learned only when you solve it again on a later day.

For each drill attempt, Stockfish compares the exact legal move with its best line. A sound alternative counts as a solve; a weaker move gets a checked opponent reply and, where supported, a concrete consequence. Each solve includes a calculation cue and a question with its answer. If the engine cannot confirm an assessment, the attempt is not graded. This feedback runs locally and does not use Maia-3 or a language model.

**Findable drills (Maia-3).** After analysis, the Coach asks [Maia-3](https://github.com/CSSLab/maia3) (CSSLab's human-move model) what share of players at ratings from yours minus 300 to plus 500 would play a right move in each mistake, and finds the rating where that share passes half. The daily queue takes within-reach mistakes first (find rating at most yours + 200), then up to 2 stretch drills (up to yours + 500); anything harder is not drilled but listed under **Ideas** with its line. Maia-3 runs in a Web Worker with `onnxruntime-web`, with no server. The 45.7 MB model file is downloaded once on first use, checked against a pinned SHA-256 and kept in the browser's Cache Storage. Set your rating under *Games & data*: Maia-3 learned Lichess ratings and chess.com ratings run about 200 to 400 lower, so add that if you play there. Untick *Pick drills with Maia-3* to skip the download and use the plain order.

- All data stays in your browser (IndexedDB). Use **Export all data** to back it up; browser storage can be cleared.
- Storage goes through the `CoachStore` interface in `apps/frontend/src/coach/store.ts`, so a server-backed store can replace the IndexedDB one later without touching the UI, importers or analysis.
- chess.com sometimes refuses browser requests (Cloudflare challenge). If so, save a month from `https://api.chess.com/pub/player/NAME/games/YYYY/MM` and use the file import.
- New packages: `stockfish` (the engine; **GPL-3.0**), `ts-fsrs` (the review scheduler), `onnxruntime-web` (runs Maia-3; MIT). Tests: `pnpm --filter frontend test`. To also check Maia-3's probabilities against saved lab values, download `maia3_simplified.onnx` from `CSSLab/maia-platform-frontend` (`public/maia3/`) and run `MAIA3_ONNX=/path/to/maia3_simplified.onnx pnpm --filter frontend test`.

## 📄 Licence

AGPL-3.0 (see `LICENSE`), because the Coach ships and runs Maia-3's model weights (AGPL-3.0) alongside GPL-3.0 Stockfish. The Maia-3 move vocabulary and model file come from CSSLab's GPL-3.0 maiachess.com frontend.

## 🎮 How to Play

1. Navigate to the application in your browser
2. Open Play, choose **Find opponent**, and wait for a match; **Leave queue** cancels the search
3. Move by dragging, tapping a piece and destination, or using arrow keys and Enter on the board
4. The game validates moves and enforces chess rules; reconnect within 60 seconds after a disconnection
5. Watch a game by entering its ID in the Play lobby

## 🔧 Development

### Available Scripts

**Backend:**
- `pnpm build` - Build TypeScript to JavaScript
- `pnpm start` - Start the production server
- `pnpm test` - Build and run backend tests

**Frontend:**
- `pnpm dev` - Start development server
- `pnpm build` - Build for production
- `pnpm lint` - Run ESLint
- `pnpm preview` - Preview production build

### WebSocket API

The application uses WebSocket messages for real-time communication:

**Join Game:**
Used by a player to join a new or existing game. If `gameId` is provided, they will join as a spectator.
```json
{
  "type": "joinGame",
  "payload": {
    "gameId": "some-game-id" 
  }
}
```

**Reconnect to Game:**
Used by a player to reconnect to a game they were previously in.
```json
{
  "type": "reconnect"
}
```

**Initialize Game:**
Sent to a player when they start a new game, assigning them a color.
```json
{
  "type": "initGame",
  "payload": {
    "color": "white",
    "gameId": "some-game-id"
  }
}
```

**Make a Move:**
```json
{
  "type": "makeMove",
  "payload": {
    "move": {
      "from": "e2",
      "to": "e4"
    }
  }
}
```

**Leave queue:** Send `{"type":"leaveQueue"}`; the server replies with `{"type":"queueLeft"}`.

**Errors:** The server sends `{"type":"error","payload":{"message":"Game not found. Check the ID and try again."}}` for an unavailable spectator game. A failed reconnect sends `{"type":"reconnectFailed"}`.

**Game Over:**
```json
{
  "type": "gameOver",
  "payload": {
    "winner": "white"
  }
}
```

**Game State:**
Sent to spectators to provide the current state of the game.
```json
{
  "type": "gameState",
  "payload": {
    "moves": [],
    "turn": "w",
    "fen": "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    "gameId": "some-game-id"
  }
}
```

## 🚧 Roadmap

- [ ] **Chess Clock** - Add time controls for games
- [x] **Spectators** - Allow users to watch ongoing games
- [x] **State Management** - Implement proper game state management
- [ ] **Authentication** - User accounts and persistent sessions
- [x] **Reconnection** - Handle connection drops gracefully
- [ ] **Game History** - Save and replay completed games
- [ ] **Tournaments** - Organize competitive events

## 🙏 Acknowledgments

- [chess.js](https://github.com/jhlywa/chess.js) - Chess game logic
- [react-chessboard](https://github.com/Clariity/react-chessboard) - Chess board component
- [Tailwind CSS](https://tailwindcss.com/) - CSS framework