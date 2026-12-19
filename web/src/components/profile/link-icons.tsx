import {
  BookOpen, Briefcase, CalendarDays, Camera, Coffee, Download, Dumbbell, FileText, Gift, Globe, GraduationCap, Heart,
  Image, Mail, MapPin, Mic, Music, Phone, Star, Store, Ticket, Users, Utensils, Video, type LucideIcon,
} from "lucide-react";
import type { LinkIcon } from "@/features/blocks/link-options";

/** The icons a link can show instead of a thumbnail, shared by the page and the editor. */
export const LINK_ICON_COMPONENTS: Record<LinkIcon, LucideIcon> = {
  globe: Globe, store: Store, calendar: CalendarDays, ticket: Ticket, mail: Mail, phone: Phone, "map-pin": MapPin, book: BookOpen,
  file: FileText, download: Download, camera: Camera, image: Image, video: Video, music: Music, mic: Mic, heart: Heart, star: Star,
  gift: Gift, briefcase: Briefcase, "graduation-cap": GraduationCap, utensils: Utensils, coffee: Coffee, dumbbell: Dumbbell, users: Users,
};
