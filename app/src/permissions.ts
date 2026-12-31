import type { ShareRole } from "./api";

export const permissions: Record<ShareRole, { label: string; hint: string }> = {
    subscriber: { label: "Read only", hint: "Can view this task." },
    editor: { label: "Editor", hint: "Can view this task and change its status." },
    admin: { label: "Administrator", hint: "Can edit, share and delete this task." },
};
