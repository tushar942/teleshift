#!/bin/bash

# Exit immediately if a command exits with a non-zero status
set -e

# Check if .env file exists, if not copy it from .env.example
if [ ! -f .env ] && [ -f .env.example ]; then
  echo "⚠️ .env file not found. Copying from .env.example..."
  cp .env.example .env
  echo "👉 Please edit the .env file with your actual configuration values."
fi

echo "📦 Installing dependencies..."
npm install --legacy-peer-deps

echo "🛠️ Building the project..."
npm run build

echo "🚀 Starting the application..."
npm start
