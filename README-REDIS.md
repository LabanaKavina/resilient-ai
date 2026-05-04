# Redis Setup Guide

## Quick Start with Docker (Recommended)

### Prerequisites
- Docker Desktop installed on Windows

### Start Redis

```bash
# From the Resilient-agent directory
docker-compose up -d
```

This will:
- Start Redis on port 6379
- Enable data persistence
- Auto-restart on system reboot

### Stop Redis

```bash
docker-compose down
```

### Check Redis Status

```bash
# Check if Redis is running
docker ps | grep redis

# Test Redis connection
docker exec -it resilient-agent-redis redis-cli ping
# Should return: PONG
```

## Alternative: Install Redis Directly

### Option 1: Using WSL (Windows Subsystem for Linux)

```bash
# Open WSL terminal
wsl

# Install Redis
sudo apt-get update
sudo apt-get install redis-server

# Start Redis
sudo service redis-server start

# Test connection
redis-cli ping
```

### Option 2: Using Chocolatey

```bash
# Install Chocolatey first if needed: https://chocolatey.org/install

# Install Redis
choco install redis-64

# Start Redis
redis-server
```

## Verify Connection

After starting Redis, test the connection:

```bash
# From the server directory
cd server
npm run dev
```

You should see:
```
Redis connected successfully
```

## Troubleshooting

### Connection Refused Error

If you see `ECONNREFUSED` errors:

1. **Check if Redis is running:**
   ```bash
   docker ps | grep redis
   ```

2. **Check Redis logs:**
   ```bash
   docker logs resilient-agent-redis
   ```

3. **Verify port 6379 is not in use:**
   ```bash
   netstat -ano | findstr :6379
   ```

4. **Restart Redis:**
   ```bash
   docker-compose restart
   ```

### Redis Not Starting

1. **Check Docker is running:**
   - Open Docker Desktop
   - Ensure Docker engine is running

2. **Check for port conflicts:**
   - Another service might be using port 6379
   - Modify `docker-compose.yml` to use a different port:
     ```yaml
     ports:
       - "6380:6379"  # Use port 6380 instead
     ```
   - Update `.env` file:
     ```
     REDIS_URL=redis://localhost:6380
     ```

## Redis GUI Tools (Optional)

For easier Redis management, consider installing:

- **RedisInsight**: https://redis.com/redis-enterprise/redis-insight/
- **Another Redis Desktop Manager**: https://github.com/qishibo/AnotherRedisDesktopManager

These tools let you visualize and manage Redis data through a GUI.
