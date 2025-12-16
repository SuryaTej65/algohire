import subprocess
import os
from pathlib import Path
from pymongo import MongoClient
from datetime import datetime, timezone
import logging
from dotenv import load_dotenv

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

mongo_url = os.environ['MONGO_URL']
client = MongoClient(mongo_url)
db = client[os.environ['DB_NAME']]

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

VARIANT_CONFIGS = {
    "V1": {
        "container": "mp4",
        "video_codec": "libx264",
        "audio_codec": "aac",
        "preset": "medium"
    },
    "V2": {
        "container": "webm",
        "video_codec": "libvpx-vp9",
        "audio_codec": "libopus",
        "preset": "faster"
    }
}

PROFILE_CONFIGS = {
    "P1": {"resolution": "854x480", "bitrate": "1000k", "label": "480p"},
    "P2": {"resolution": "1280x720", "bitrate": "2500k", "label": "720p"},
    "P3": {"resolution": "1920x1080", "bitrate": "5000k", "label": "1080p"}
}

def process_video(task_id, video_id, input_path, variant, profile, output_dir):
    try:
        logger.info(f"Starting task {task_id}: {variant}-{profile}")
        
        db.tasks.update_one(
            {"id": task_id},
            {"$set": {"status": "processing", "progress": 10}}
        )
        
        variant_config = VARIANT_CONFIGS.get(variant)
        profile_config = PROFILE_CONFIGS.get(profile)
        
        if not variant_config or not profile_config:
            raise ValueError(f"Invalid variant or profile: {variant}, {profile}")
        
        output_filename = f"{video_id}_{variant}_{profile}.{variant_config['container']}"
        output_path = Path(output_dir) / output_filename
        
        resolution = profile_config["resolution"]
        bitrate = profile_config["bitrate"]
        video_codec = variant_config["video_codec"]
        audio_codec = variant_config["audio_codec"]
        
        cmd = [
            "ffmpeg",
            "-i", input_path,
            "-vf", f"scale={resolution}",
            "-c:v", video_codec,
            "-b:v", bitrate,
            "-c:a", audio_codec,
            "-preset", variant_config["preset"],
            "-y",
            str(output_path)
        ]
        
        logger.info(f"FFmpeg command: {' '.join(cmd)}")
        
        db.tasks.update_one(
            {"id": task_id},
            {"$set": {"progress": 30}}
        )
        
        result = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=600
        )
        
        if result.returncode != 0:
            error_msg = result.stderr[-500:] if result.stderr else "FFmpeg failed"
            logger.error(f"FFmpeg error for task {task_id}: {error_msg}")
            raise Exception(f"FFmpeg error: {error_msg}")
        
        if not output_path.exists():
            raise Exception("Output file not created")
        
        db.tasks.update_one(
            {"id": task_id},
            {"$set": {
                "status": "completed",
                "progress": 100,
                "completedAt": datetime.now(timezone.utc).isoformat(),
                "outputPath": str(output_path)
            }}
        )
        
        logger.info(f"Task {task_id} completed successfully")
        
    except subprocess.TimeoutExpired:
        error_msg = "Processing timeout (10 minutes)"
        logger.error(f"Task {task_id} timeout")
        db.tasks.update_one(
            {"id": task_id},
            {"$set": {
                "status": "failed",
                "errorMessage": error_msg,
                "completedAt": datetime.now(timezone.utc).isoformat()
            }}
        )
    
    except Exception as e:
        error_msg = str(e)[:500]
        logger.error(f"Task {task_id} failed: {error_msg}")
        db.tasks.update_one(
            {"id": task_id},
            {"$set": {
                "status": "failed",
                "errorMessage": error_msg,
                "completedAt": datetime.now(timezone.utc).isoformat()
            }}
        )