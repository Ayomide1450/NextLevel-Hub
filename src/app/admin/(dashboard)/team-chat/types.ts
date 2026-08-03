export type ChannelSummary = {
  id: string;
  slug: string | null;
  name: string;
  topic: string | null;
  isCustom: boolean;
  minRank: string | null;
  archivedAt: string | null;
  memberCount: number;
  unreadCount: number;
  lastMessageAt: string;
};

export type DmSummary = {
  id: string;
  name: string;
  participants: { adminId: string; adminName: string }[];
  unreadCount: number;
  latest: { senderName: string; content: string; createdAt: string } | null;
};

export type Reaction = { id: string; adminId: string; adminName: string; emoji: string };

export type DmReceipt = { adminId: string; adminName: string; lastReadAt: string | null };

export type ChannelMessage = {
  id: string;
  channelId: string;
  senderId: string;
  senderName: string;
  senderRole: string;
  content: string;
  parentMessageId: string | null;
  mentionedAdminIds: string[];
  pinnedAt: string | null;
  pinnedByName: string | null;
  editedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
  reactions: Reaction[];
  attachments?: { id: string; filename: string; contentType: string; sizeBytes: number }[];
  _count?: { replies: number };
};

export type ChannelAttachment = {
  id: string;
  messageId: string | null;
  taskId: string | null;
  channelId: string;
  storagePath: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  uploadedById: string;
  uploadedByName: string;
  createdAt: string;
  signedUrl: string | null;
};

export type AdminTaskStatus = "TODO" | "IN_PROGRESS" | "WAITING_REVIEW" | "COMPLETED" | "CANCELLED";

export type AdminTask = {
  id: string;
  title: string;
  description: string | null;
  status: AdminTaskStatus;
  assignedToId: string | null;
  assignedToName: string | null;
  createdById: string;
  createdByName: string;
  channelId: string | null;
  sourceMessageId: string | null;
  dueDate: string | null;
  createdAt: string;
  updatedAt: string;
  _count?: { comments: number; attachments: number };
};

export const ROLE_LABEL: Record<string, string> = {
  STAFF: "Staff",
  MANAGER: "Manager",
  MASTER: "Master Admin",
  WEB_MASTER: "Web Master",
};
