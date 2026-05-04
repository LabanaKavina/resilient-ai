# Resilient Automation Agent

A full-stack application with React (Vite) frontend and Node.js/Express backend.

## Project Structure

```
Resilient-agent/
├── client/          # React frontend (Vite)
│   ├── src/
│   │   ├── App.jsx
│   │   ├── main.jsx
│   │   ├── App.css
│   │   └── index.css
│   ├── index.html
│   ├── package.json
│   └── vite.config.js
│
└── server/          # Node.js/Express backend
    ├── index.js
    ├── package.json
    └── .env
```

## Features

### Frontend (Client)
- ⚛️ React 18 with functional components
- ⚡ Vite for fast development and building
- 🎨 Modern CSS styling
- 🔄 API integration with backend
- 📦 ESLint configuration

### Backend (Server)
- 🚀 Express.js server
- 🔌 CORS enabled
- 🌍 Environment variables support
- 📡 RESTful API endpoints
- 🔥 Hot reload with nodemon

## Getting Started

### Prerequisites
- Node.js (v16 or higher)
- npm or yarn
- **Redis** (required for queue management and state persistence)
  - See [Redis Setup Guide](./README-REDIS.md) for installation instructions

### Installation

#### Step 1: Start Redis

**Using Docker (Recommended):**
```bash
# From the Resilient-agent directory
docker-compose up -d
```

**Alternative methods:** See [Redis Setup Guide](./README-REDIS.md)

#### Step 2: Install Dependencies

**Option 1: Install all dependencies at once (from root directory)**
```bash
npm run install:all
```

**Option 2: Install separately**

1. **Install Client Dependencies**
   ```bash
   cd client
   npm install
   ```

2. **Install Server Dependencies**
   ```bash
   cd server
   npm install
   ```

### Running the Application

**Option 1: Run from root directory**
```bash
# Terminal 1 - Start backend
npm run dev:server

# Terminal 2 - Start frontend
npm run dev:client
```

**Option 2: Run from individual directories**

1. **Start the Backend Server**
   ```bash
   cd server
   npm run dev
   ```
   Server will run on `http://localhost:5000`

2. **Start the Frontend (in a new terminal)**
   ```bash
   cd client
   npm run dev
   ```
   Client will run on `http://localhost:3000`

### Building for Production

**Build the client:**
```bash
# From root
npm run build:client

# Or from client directory
cd client
npm run build
```

**Run the server in production:**
```bash
# From root
npm run start:server

# Or from server directory
cd server
npm start
```

## API Endpoints

- `GET /api/hello` - Returns a welcome message
- `GET /api/status` - Returns server status and timestamp

## Environment Variables

### Server (.env)
```
PORT=5000
NODE_ENV=development
```

## Available Scripts

### Root Level
- `npm run install:all` - Install dependencies for both client and server
- `npm run install:client` - Install client dependencies only
- `npm run install:server` - Install server dependencies only
- `npm run dev:client` - Start client development server
- `npm run dev:server` - Start server development server
- `npm run build:client` - Build client for production
- `npm run start:server` - Start server in production mode

### Client
- `npm run dev` - Start development server
- `npm run build` - Build for production
- `npm run preview` - Preview production build
- `npm run lint` - Run ESLint

### Server
- `npm run dev` - Start development server with nodemon
- `npm start` - Start production server

## Tech Stack

### Frontend
- React 18
- Vite
- Axios
- ESLint

### Backend
- Node.js
- Express
- CORS
- dotenv

## License

ISC
