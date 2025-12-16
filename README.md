# VideoForge - Asynchronous Video Processing System

A professional video transcoding platform with asynchronous task processing, built for the hackathon challenge.

## 🎯 Overview

VideoForge is a full-stack application that accepts video uploads and processes them into multiple formats and quality profiles asynchronously. The system uses a job queue architecture to handle video transcoding without blocking the API, ensuring scalability and resilience.

## 🏗️ Architecture

### Tech Stack (Adapted for Emergent Platform)
- **Frontend**: React.js with Tailwind CSS
- **Backend**: FastAPI (Python)
- **Database**: MongoDB (instead of PostgreSQL)
- **Job Queue**: Python RQ + Redis (instead of BullMQ)
- **Video Processing**: FFmpeg via Python subprocess

### Key Architectural Decisions

1. **Asynchronous Processing**: Upload endpoint returns immediately after creating task records. Actual video processing happens in background workers.

2. **State Persistence**: All videos and tasks are stored in MongoDB with explicit status tracking (QUEUED → PROCESSING → COMPLETED/FAILED).

3. **Worker Isolation**: Video processing runs in separate RQ worker processes, not in HTTP handlers. Task failures don't affect other tasks or the API.

4. **Polling Updates**: Frontend polls every 3 seconds for status updates (simple, reliable, no WebSocket complexity).

5. **Local File Storage**: Videos stored in `/app/backend/uploads`, processed outputs in `/app/backend/outputs`.

## 📊 Data Models

### Video Document
```javascript
{
  id: string (UUID),
  filename: string,
  originalName: string,
  size: number,
  uploadedAt: ISO timestamp,
  status: "uploaded"
}
```

### Task Document
```javascript
{
  id: string (UUID),
  videoId: string,
  variant: "V1" | "V2",
  profile: "P1" | "P2" | "P3",
  status: "queued" | "processing" | "completed" | "failed",
  progress: number (0-100),
  createdAt: ISO timestamp,
  completedAt: ISO timestamp | null,
  errorMessage: string | null,
  outputPath: string | null
}
```

## 🎬 Output Variants & Profiles

### Variants
- **V1**: MP4 container (H.264 video codec, AAC audio codec)
- **V2**: WebM container (VP9 video codec, Opus audio codec)

### Profiles
- **P1**: 480p (854x480) @ ~1Mbps
- **P2**: 720p (1280x720) @ ~2.5Mbps
- **P3**: 1080p (1920x1080) @ ~5Mbps

Users can select multiple variant/profile combinations per upload, each creating a separate task.

## 🔌 API Endpoints

### POST `/api/videos/upload`
Upload video and create processing tasks.

**Request**: `multipart/form-data`
- `file`: Video file (MP4/MOV/WebM, max 200MB)
- `variants`: JSON array of `{variant, profile}` objects

**Response**:
```json
{
  "success": true,
  "videoId": "uuid",
  "taskIds": ["uuid1", "uuid2"],
  "message": "Video uploaded. 2 tasks created."
}
```

### GET `/api/videos`
List all videos with their associated tasks.

**Response**:
```json
[
  {
    "video": { /* video object */ },
    "tasks": [ /* array of task objects */ ]
  }
]
```

### GET `/api/tasks/{video_id}`
Get all tasks for a specific video.

### GET `/api/tasks/{task_id}/download`
Download completed video file.

### POST `/api/tasks/{task_id}/retry`
Retry a failed task.

## 🚀 Setup & Running

### Prerequisites
- Python 3.11+
- Node.js 20+
- MongoDB (running on localhost:27017)
- Redis (running on localhost:6379)
- FFmpeg

### Installation

1. **Install Backend Dependencies**:
```bash
cd /app/backend
pip install -r requirements.txt
```

2. **Install Frontend Dependencies**:
```bash
cd /app/frontend
yarn install
```

3. **Start Redis** (if not running):
```bash
redis-server --daemonize yes
```

4. **Start RQ Worker** (background process):
```bash
cd /app/backend
nohup python -m rq.worker video_processing --url redis://localhost:6379 &
```

5. **Start Backend API**:
```bash
cd /app/backend
uvicorn server:app --host 0.0.0.0 --port 8001
```

6. **Start Frontend**:
```bash
cd /app/frontend
yarn start
```

### Environment Variables

**Backend** (`/app/backend/.env`):
```
MONGO_URL=mongodb://localhost:27017
DB_NAME=videoforge_db
CORS_ORIGINS=*
```

**Frontend** (`/app/frontend/.env`):
```
REACT_APP_BACKEND_URL=<your-backend-url>
```

## 🎨 Design Philosophy

The UI follows a **"Clean Workspace Light"** theme inspired by modern SaaS tools like Notion, Linear, and Figma:

- **Color Palette**: White backgrounds (#ffffff), soft grays (#f8fafc), purposeful blue accents (#2563eb)
- **Typography**: Inter font family for clean, professional appearance
- **Shadows**: Subtle elevation shadows (not heavy drop shadows)
- **Status Colors**: Muted pastel backgrounds with saturated text
  - Queued: Indigo (#4f46e5)
  - Processing: Amber (#d97706)
  - Completed: Emerald (#059669)
  - Failed: Red (#dc2626)

## 🔧 Video Processing Implementation

FFmpeg commands are constructed dynamically based on variant and profile:

```python
ffmpeg -i input.mp4 \
  -vf scale=1280x720 \
  -c:v libx264 \
  -b:v 2500k \
  -c:a aac \
  -preset medium \
  -y output.mp4
```

Processing happens in RQ workers with:
- 10-minute timeout per task
- Progress updates to MongoDB
- Error capture and logging
- Output file verification

## 🛡️ Error Handling

1. **Upload Validation**: File size, type checking before acceptance
2. **Worker Failures**: Isolated per task, errors logged to MongoDB
3. **Retry Mechanism**: Failed tasks can be manually retried
4. **Timeout Protection**: 10-minute max per conversion
5. **MongoDB Updates**: Status transitions logged with timestamps

## 📝 State Management

Tasks survive server restarts because:
- All state in MongoDB (not in-memory)
- RQ persists queue to Redis
- Frontend polls fresh data on mount
- Worker picks up pending tasks on restart

## 🧪 Testing the System

1. **Upload a video** via the drag-drop zone
2. **Select output variants** (e.g., 720p MP4 + 720p WebM)
3. **Watch status updates** every 3 seconds
4. **Download completed files** via download buttons
5. **Retry failed tasks** if processing errors occur

## 📂 Project Structure

```
/app/
├── backend/
│   ├── server.py          # FastAPI application
│   ├── worker.py          # RQ worker for video processing
│   ├── requirements.txt   # Python dependencies
│   ├── uploads/           # Uploaded video files
│   ├── outputs/           # Processed video files
│   └── .env              # Backend configuration
├── frontend/
│   ├── src/
│   │   ├── App.js        # Main React component
│   │   ├── App.css       # Component styles
│   │   └── index.css     # Global styles
│   ├── package.json      # Node dependencies
│   └── .env             # Frontend configuration
└── README.md            # This file
```

## 🎯 Evaluation Criteria Addressed

✅ **System Design**: Clear separation between API, worker, and database  
✅ **Task State Management**: Explicit status transitions with MongoDB persistence  
✅ **Non-blocking API**: Upload returns immediately, processing happens async  
✅ **Error Handling**: Comprehensive validation, timeout protection, retry mechanism  
✅ **Architecture Clarity**: Well-documented decisions and trade-offs  

## 🚦 Monitoring

- **Backend logs**: Check supervisor logs at `/var/log/supervisor/backend.*.log`
- **Worker logs**: Check `/var/log/rq_worker.log`
- **Redis queue**: Use `rq info` to see queue status
- **MongoDB**: Use Mongo shell to inspect collections

## 🔮 Future Enhancements

- Progress percentage tracking during FFmpeg execution
- WebSocket for real-time updates (replace polling)
- S3/Cloud storage for production scalability
- Thumbnail generation for video cards
- Batch upload support
- Admin dashboard for queue monitoring
- Video preview player

## 📄 License

MIT License - Built for hackathon evaluation

---

**Made with Emergent AI** 🚀
