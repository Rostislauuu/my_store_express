import { BadgeCheckIcon, CircleAlertIcon } from "lucide-react";

import { ROLE_LABELS, ROLES, type TApiAdminUser, type TRole } from "@/api/auth";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DateTime } from "@/shared/date-time";

type TUsersTableProps = {
  users: TApiAdminUser[];
  currentUserId: number | null;
  rowErrors: Record<number, string>;
  // The row whose role change is being saved, if any.
  pendingUserId: number | null;
  onRoleChange: (user: TApiAdminUser, role: TRole) => void;
};

export const UsersTable = ({ users, currentUserId, rowErrors, pendingUserId, onRoleChange }: TUsersTableProps) => (
  <Table>
    <TableHeader>
      <TableRow>
        <TableHead>User</TableHead>
        <TableHead>Role</TableHead>
        <TableHead className="hidden md:table-cell">Email</TableHead>
        <TableHead className="hidden lg:table-cell">Last login</TableHead>
        <TableHead className="hidden lg:table-cell">Joined</TableHead>
      </TableRow>
    </TableHeader>
    <TableBody>
      {users.map((user) => {
        const isSelf = user.id === currentUserId;
        const error = rowErrors[user.id];
        const hintId = `user-${user.id}-role-hint`;

        return (
          <TableRow key={user.id}>
            <TableCell className="max-w-56 whitespace-normal">
              <div className="flex flex-wrap items-center gap-2 font-medium">
                {user.name}
                {isSelf && <Badge variant="secondary">You</Badge>}
              </div>
              <div className="text-xs break-all text-muted-foreground">{user.email}</div>
            </TableCell>
            <TableCell className="align-top whitespace-normal">
              <Select
                value={user.role}
                onValueChange={(value) => onRoleChange(user, value as TRole)}
                disabled={isSelf || pendingUserId === user.id}
              >
                <SelectTrigger
                  size="sm"
                  className="w-32"
                  aria-label={`Role for ${user.name}`}
                  aria-describedby={isSelf || error ? hintId : undefined}
                  aria-invalid={Boolean(error)}
                  data-testid={`user-${user.id}-role-select`}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ROLES.map((role) => (
                    <SelectItem key={role} value={role}>
                      {ROLE_LABELS[role]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {isSelf && (
                <p id={hintId} className="mt-1 text-xs text-muted-foreground">
                  You can&apos;t change your own role.
                </p>
              )}
              {error && (
                <p id={hintId} role="alert" className="mt-1 flex items-center gap-1 text-xs text-destructive">
                  <CircleAlertIcon className="size-3 shrink-0" aria-hidden />
                  {error}
                </p>
              )}
            </TableCell>
            <TableCell className="hidden md:table-cell">
              {user.emailVerified ? (
                <span className="flex items-center gap-1.5 text-sm">
                  <BadgeCheckIcon className="size-4 text-secondary-foreground" aria-hidden />
                  Verified
                </span>
              ) : (
                <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  <CircleAlertIcon className="size-4" aria-hidden />
                  Not verified
                </span>
              )}
            </TableCell>
            <TableCell className="hidden lg:table-cell">
              {user.lastLoginAt ? <DateTime value={user.lastLoginAt} /> : <span className="text-muted-foreground">Never</span>}
            </TableCell>
            <TableCell className="hidden lg:table-cell">
              <DateTime value={user.createdAt} dateOnly />
            </TableCell>
          </TableRow>
        );
      })}
    </TableBody>
  </Table>
);
