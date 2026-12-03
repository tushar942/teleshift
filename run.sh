#!/bin/bash

# Exit immediately if a command exits with a non-zero status
set -e

echo "🔄 Updating git remote with token..."
git remote set-url origin https://KunalG932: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@github.com/KunalG932/otp-bot.git

echo "📥 Pulling latest changes from GitHub..."
git pull origin main

echo "🟢 Starting the application..."
bash start.sh
