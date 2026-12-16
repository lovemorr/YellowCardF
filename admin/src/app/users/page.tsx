"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { DashboardLayout } from "@/components/dashboard-layout"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import {
  createAdminUser,
  deleteAdminUser,
  getAdminUsers,
  getMe,
  isUnauthorizedError,
  type AdminUser,
} from "@/lib/api"
import { AlertCircle, CheckCircle, Loader2, Lock, Trash2, User, Users2 } from "lucide-react"

export default function UsersPage() {
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [users, setUsers] = useState<AdminUser[]>([])
  const [currentUserId, setCurrentUserId] = useState<number | null>(null)
  const [loadingList, setLoadingList] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [deletingId, setDeletingId] = useState<number | null>(null)
  const [message, setMessage] = useState("")
  const [isSuccess, setIsSuccess] = useState(false)
  const router = useRouter()

  useEffect(() => {
    let active = true
    Promise.all([getMe(), getAdminUsers()])
      .then(([me, list]) => {
        if (!active) return
        setCurrentUserId(me.user.id)
        setUsers(list)
        setLoadingList(false)
      })
      .catch((err) => {
        if (!active) return
        if (isUnauthorizedError(err)) {
          router.push("/login")
          return
        }
        setMessage(err instanceof Error ? err.message : "Failed to load admin users")
        setIsSuccess(false)
        setLoadingList(false)
      })

    return () => {
      active = false
    }
  }, [router])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setMessage("")

    try {
      const created = await createAdminUser(username, password)
      setUsers((prev) => [created, ...prev])
      setMessage(`User "${created.username}" created successfully!`)
      setIsSuccess(true)
      setUsername("")
      setPassword("")
    } catch (err) {
      if (isUnauthorizedError(err)) {
        router.push("/login")
        return
      }
      setMessage(err instanceof Error ? err.message : "Failed to create user")
      setIsSuccess(false)
    } finally {
      setSubmitting(false)
    }
  }

  const handleDeleteUser = async (user: AdminUser) => {
    if (!confirm(`Delete admin account "${user.username}"?`)) return
    setDeletingId(user.id)
    setMessage("")
    try {
      await deleteAdminUser(user.id)
      setUsers((prev) => prev.filter((u) => u.id !== user.id))
      setMessage(`Deleted admin "${user.username}"`)
      setIsSuccess(true)
    } catch (err) {
      if (isUnauthorizedError(err)) {
        router.push("/login")
        return
      }
      setMessage(err instanceof Error ? err.message : "Failed to delete user")
      setIsSuccess(false)
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <DashboardLayout title="Users">
      <div className="grid gap-6 lg:grid-cols-2 max-w-4xl">
        {/* Create User */}
        <Card className="border-border dark:border-slate-800/50 bg-card dark:bg-slate-900/50 h-fit">
          <CardHeader>
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-violet-500 to-purple-600 flex items-center justify-center shadow-lg shadow-violet-500/20">
                <Users2 className="h-5 w-5 text-white" />
              </div>
              <div>
                <CardTitle className="text-lg font-semibold text-foreground">Add Admin User</CardTitle>
                <CardDescription className="text-muted-foreground">Create a new admin account</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="username" className="text-sm font-medium text-foreground">Username</Label>
                <div className="relative">
                  <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    minLength={2}
                    required
                    className="h-10 pl-10 bg-muted/50 dark:bg-slate-800/50 border-border dark:border-slate-700/50 rounded-xl"
                    placeholder="Enter username"
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="password" className="text-sm font-medium text-foreground">Password</Label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    minLength={6}
                    required
                    className="h-10 pl-10 bg-muted/50 dark:bg-slate-800/50 border-border dark:border-slate-700/50 rounded-xl"
                    placeholder="Minimum 6 characters"
                  />
                </div>
              </div>
              {message && (
                <div
                  className={`flex items-center gap-2 rounded-xl p-3 ${
                    isSuccess
                      ? "bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400"
                      : "bg-red-500/10 border border-red-500/20 text-red-500"
                  }`}
                >
                  {isSuccess ? <CheckCircle className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0" />}
                  <p className="text-sm">{message}</p>
                </div>
              )}
              <Button
                type="submit"
                disabled={submitting}
                className="bg-gradient-to-r from-violet-500 to-purple-600 hover:from-violet-600 hover:to-purple-700 shadow-lg shadow-violet-500/25 rounded-xl"
              >
                {submitting ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Creating...
                  </>
                ) : (
                  <>
                    <Users2 className="mr-2 h-4 w-4" />
                    Create User
                  </>
                )}
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Active Admin Users */}
        <Card className="border-border dark:border-slate-800/50 bg-card dark:bg-slate-900/50 h-fit">
          <CardHeader>
            <CardTitle className="text-lg font-semibold text-foreground">Existing Admins</CardTitle>
            <CardDescription>Accounts with access to the admin portal</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {loadingList ? (
              <div className="space-y-2.5">
                {[1, 2].map((i) => (
                  <div key={i} className="flex items-center justify-between p-3 rounded-xl bg-muted/40">
                    <Skeleton className="h-4 w-32" />
                    <Skeleton className="h-7 w-7 rounded-lg" />
                  </div>
                ))}
              </div>
            ) : users.length === 0 ? (
              <p className="text-sm text-muted-foreground py-4">No admin accounts found.</p>
            ) : (
              users.map((u) => {
                const isSelf = currentUserId === u.id
                return (
                  <div
                    key={u.id}
                    className="flex items-center justify-between p-3 rounded-xl border border-border dark:border-slate-800/60 bg-muted/30 dark:bg-slate-800/30"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="h-8 w-8 rounded-lg bg-blue-500/10 text-blue-500 flex items-center justify-center text-xs font-bold uppercase shrink-0">
                        {u.username.substring(0, 2)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-foreground truncate">{u.username}</span>
                          {isSelf && (
                            <Badge variant="secondary" className="text-[10px]">
                              You
                            </Badge>
                          )}
                        </div>
                        {u.created_at && (
                          <p className="text-[11px] text-muted-foreground">
                            Created {new Date(u.created_at).toLocaleDateString()}
                          </p>
                        )}
                      </div>
                    </div>
                    <Button
                      size="icon"
                      variant="ghost"
                      disabled={isSelf || deletingId === u.id}
                      onClick={() => handleDeleteUser(u)}
                      className="h-8 w-8 rounded-lg text-muted-foreground hover:text-red-500 hover:bg-red-500/10 disabled:opacity-40"
                      title={isSelf ? "Active account" : "Delete user"}
                      aria-label={`Delete ${u.username}`}
                    >
                      {deletingId === u.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Trash2 className="h-4 w-4" />
                      )}
                    </Button>
                  </div>
                )
              })
            )}
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  )
}
