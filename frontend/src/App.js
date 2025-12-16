import { useState, useEffect } from "react";
import "@/App.css";
import axios from "axios";
import { useDropzone } from "react-dropzone";
import { Upload, Clock, CheckCircle, XCircle, Loader2, Download, RotateCcw, Film } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

const VARIANTS = [
  { id: "V1-P1", variant: "V1", profile: "P1", label: "480p MP4", desc: "H.264/AAC, ~1Mbps" },
  { id: "V1-P2", variant: "V1", profile: "P2", label: "720p MP4", desc: "H.264/AAC, ~2.5Mbps" },
  { id: "V1-P3", variant: "V1", profile: "P3", label: "1080p MP4", desc: "H.264/AAC, ~5Mbps" },
  { id: "V2-P1", variant: "V2", profile: "P1", label: "480p WebM", desc: "VP9/Opus, ~1Mbps" },
  { id: "V2-P2", variant: "V2", profile: "P2", label: "720p WebM", desc: "VP9/Opus, ~2.5Mbps" },
  { id: "V2-P3", variant: "V2", profile: "P3", label: "1080p WebM", desc: "VP9/Opus, ~5Mbps" },
];

const StatusBadge = ({ status, progress }) => {
  const configs = {
    queued: {
      icon: Clock,
      text: "QUEUED",
      className: "bg-indigo-50 text-indigo-600 border-indigo-200"
    },
    processing: {
      icon: Loader2,
      text: `PROCESSING ${progress}%`,
      className: "bg-amber-50 text-amber-600 border-amber-200"
    },
    completed: {
      icon: CheckCircle,
      text: "COMPLETED",
      className: "bg-emerald-50 text-emerald-600 border-emerald-200"
    },
    failed: {
      icon: XCircle,
      text: "FAILED",
      className: "bg-red-50 text-red-600 border-red-200"
    }
  };

  const config = configs[status] || configs.queued;
  const Icon = config.icon;

  return (
    <span 
      data-testid={`status-badge-${status}`}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${config.className}`}
    >
      <Icon className={`w-3 h-3 ${status === 'processing' ? 'animate-spin' : ''}`} />
      {config.text}
    </span>
  );
};

const formatFileSize = (bytes) => {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
};

const formatTimeAgo = (isoDate) => {
  const now = new Date();
  const date = new Date(isoDate);
  const seconds = Math.floor((now - date) / 1000);
  
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} minutes ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} hours ago`;
  return `${Math.floor(seconds / 86400)} days ago`;
};

function App() {
  const [videos, setVideos] = useState([]);
  const [selectedVariants, setSelectedVariants] = useState(["V1-P2", "V2-P2"]);
  const [uploading, setUploading] = useState(false);

  const fetchVideos = async () => {
    try {
      const response = await axios.get(`${API}/videos`);
      setVideos(response.data);
    } catch (error) {
      console.error("Error fetching videos:", error);
    }
  };

  useEffect(() => {
    fetchVideos();
    const interval = setInterval(fetchVideos, 3000);
    return () => clearInterval(interval);
  }, []);

  const onDrop = async (acceptedFiles) => {
    if (acceptedFiles.length === 0) return;
    
    const file = acceptedFiles[0];
    
    if (file.size > 200 * 1024 * 1024) {
      toast.error("File too large. Max 200MB allowed.");
      return;
    }

    if (selectedVariants.length === 0) {
      toast.error("Please select at least one output variant.");
      return;
    }

    setUploading(true);
    
    try {
      const formData = new FormData();
      formData.append("file", file);
      
      const variantConfigs = selectedVariants.map(id => {
        const v = VARIANTS.find(v => v.id === id);
        return { variant: v.variant, profile: v.profile };
      });
      formData.append("variants", JSON.stringify(variantConfigs));
      
      await axios.post(`${API}/videos/upload`, formData, {
        headers: { "Content-Type": "multipart/form-data" }
      });
      
      toast.success(`Video uploaded! ${selectedVariants.length} tasks created.`);
      fetchVideos();
    } catch (error) {
      console.error("Upload error:", error);
      toast.error(error.response?.data?.detail || "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: {
      'video/mp4': ['.mp4'],
      'video/quicktime': ['.mov'],
      'video/webm': ['.webm']
    },
    maxSize: 200 * 1024 * 1024,
    multiple: false,
    disabled: uploading
  });

  const toggleVariant = (variantId) => {
    setSelectedVariants(prev => 
      prev.includes(variantId) 
        ? prev.filter(id => id !== variantId)
        : [...prev, variantId]
    );
  };

  const downloadTask = async (taskId, videoName, variant, profile) => {
    try {
      const response = await axios.get(`${API}/tasks/${taskId}/download`, {
        responseType: 'blob'
      });
      
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `${videoName}_${variant}_${profile}.${variant === 'V1' ? 'mp4' : 'webm'}`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      
      toast.success("Download started");
    } catch (error) {
      console.error("Download error:", error);
      toast.error("Download failed");
    }
  };

  const retryTask = async (taskId) => {
    try {
      await axios.post(`${API}/tasks/${taskId}/retry`);
      toast.success("Task requeued");
      fetchVideos();
    } catch (error) {
      console.error("Retry error:", error);
      toast.error(error.response?.data?.detail || "Retry failed");
    }
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-white border-b border-slate-200" data-testid="header">
        <div className="max-w-7xl mx-auto px-6 md:px-8 lg:px-12 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Film className="w-7 h-7 text-blue-600" />
            <h1 className="text-2xl font-semibold text-slate-900">VideoForge</h1>
          </div>
        </div>
      </header>

      <div className="max-w-7xl mx-auto p-6 md:p-8 lg:p-12">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-8">
          <div className="lg:col-span-2">
            <div
              {...getRootProps()}
              data-testid="upload-dropzone"
              className={`border-2 border-dashed rounded-xl p-12 text-center transition-all cursor-pointer group bg-white ${
                isDragActive 
                  ? 'border-blue-500 bg-blue-50' 
                  : 'border-slate-300 hover:border-blue-500 hover:bg-blue-50/50'
              } ${uploading ? 'opacity-50 cursor-not-allowed' : ''}`}
            >
              <input {...getInputProps()} />
              <Upload className="w-12 h-12 mx-auto mb-4 text-slate-400 group-hover:text-blue-600 transition-colors" />
              {uploading ? (
                <p className="text-lg text-slate-700 font-medium">Uploading...</p>
              ) : isDragActive ? (
                <p className="text-lg text-blue-600 font-medium">Drop video here...</p>
              ) : (
                <>
                  <p className="text-lg text-slate-700 font-medium mb-2">Drag & drop video here, or click to browse</p>
                  <p className="text-sm text-slate-500">MP4, MOV, or WebM • Max 200MB</p>
                </>
              )}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm">
            <h3 className="text-sm font-semibold text-slate-700 uppercase tracking-wide mb-4">Output Variants</h3>
            <div className="space-y-2">
              {VARIANTS.map(variant => (
                <label
                  key={variant.id}
                  data-testid={`variant-option-${variant.id}`}
                  className="flex items-start gap-3 p-3 rounded-lg hover:bg-slate-50 cursor-pointer transition-colors"
                >
                  <input
                    type="checkbox"
                    checked={selectedVariants.includes(variant.id)}
                    onChange={() => toggleVariant(variant.id)}
                    className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <div className="flex-1">
                    <div className="text-sm font-medium text-slate-900">{variant.label}</div>
                    <div className="text-xs text-slate-500">{variant.desc}</div>
                  </div>
                </label>
              ))}
            </div>
            <p className="text-xs text-slate-500 mt-4">{selectedVariants.length} variant(s) selected</p>
          </div>
        </div>

        <div>
          <h2 className="text-xl font-semibold text-slate-900 mb-6">My Videos</h2>
          
          {videos.length === 0 ? (
            <div className="text-center py-16 bg-white rounded-xl border border-slate-200">
              <Film className="w-16 h-16 mx-auto mb-4 text-slate-300" />
              <p className="text-slate-500">No videos uploaded yet</p>
            </div>
          ) : (
            <div className="space-y-4">
              {videos.map(({ video, tasks }) => (
                <div
                  key={video.id}
                  data-testid={`video-card-${video.id}`}
                  className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm hover:shadow-md transition-shadow"
                >
                  <div className="flex items-start justify-between mb-4">
                    <div>
                      <h3 className="text-lg font-semibold text-slate-900 mb-1">{video.originalName}</h3>
                      <p className="text-sm text-slate-500">
                        Uploaded {formatTimeAgo(video.uploadedAt)} • {formatFileSize(video.size)}
                      </p>
                    </div>
                  </div>

                  <div className="border-t border-slate-100 pt-4 mt-4">
                    <p className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-3">Tasks</p>
                    <div className="space-y-3">
                      {tasks.map(task => (
                        <div
                          key={task.id}
                          data-testid={`task-item-${task.id}`}
                          className="flex items-center justify-between p-4 rounded-lg bg-slate-50 border border-slate-200"
                        >
                          <div className="flex-1">
                            <div className="flex items-center gap-3 mb-2">
                              <span className="font-mono text-sm font-medium text-slate-700">
                                {task.variant}-{task.profile}
                              </span>
                              <StatusBadge status={task.status} progress={task.progress} />
                            </div>
                            
                            {task.status === 'processing' && (
                              <Progress value={task.progress} className="h-1.5" data-testid={`task-progress-${task.id}`} />
                            )}
                            
                            {task.errorMessage && (
                              <p className="text-xs text-red-600 mt-2" data-testid={`task-error-${task.id}`}>
                                Error: {task.errorMessage}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-2 ml-4">
                            {task.status === 'completed' && (
                              <Button
                                size="sm"
                                onClick={() => downloadTask(task.id, video.originalName, task.variant, task.profile)}
                                data-testid={`download-button-${task.id}`}
                                className="bg-blue-600 hover:bg-blue-700 text-white shadow-sm"
                              >
                                <Download className="w-4 h-4 mr-1.5" />
                                Download
                              </Button>
                            )}
                            
                            {task.status === 'failed' && (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => retryTask(task.id)}
                                data-testid={`retry-button-${task.id}`}
                                className="bg-white border-slate-300 text-slate-700 hover:bg-slate-50 shadow-sm"
                              >
                                <RotateCcw className="w-4 h-4 mr-1.5" />
                                Retry
                              </Button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default App;