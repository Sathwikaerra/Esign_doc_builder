import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import * as authService from '../services/authService'

const AuthContext = createContext(null)

// Every page's data belongs to one organisation, so changing organisation starts the app afresh in it
function openInOrganisation(session, path = '/dashboard') {
  authService.saveSession(session)
  window.location.assign(path)
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(() => authService.getSession())

  // Called after the emailed code is verified (and the "Verified" confirmation has shown)
  const completeSignIn = (s) => {
    authService.saveSession(s)
    setSession(s)
  }

  const logout = () => {
    authService.logout()
    setSession(null)
  }

  // Re-reads the user (name, role, organisation list), e.g. after a rename or on app start
  const refreshUser = useCallback(async () => {
    const current = authService.getSession()
    if (!current?.token) return
    const { user } = await authService.fetchMe()
    const next = { ...current, user }
    authService.saveSession(next)
    setSession(next)
  }, [])

  // Sessions saved before multi-organisation support have no organisation list yet
  const hasSession = !!session?.token
  useEffect(() => {
    if (hasSession) refreshUser().catch(() => {})
  }, [hasSession, refreshUser])

  const switchOrganisation = async (organisationId) => openInOrganisation(await authService.switchOrganisation(organisationId))
  const createOrganisation = async (name) => openInOrganisation(await authService.createOrganisation(name))

  const value = {
    user: session?.user ?? null,
    isAuthenticated: !!session,
    startLogin: authService.startLogin,
    startSignup: authService.startSignup,
    verifyOtp: authService.verifyOtp,
    completeSignIn,
    resendOtp: authService.resendOtp,
    logout,
    refreshUser,
    switchOrganisation,
    createOrganisation,
    openInOrganisation,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  return useContext(AuthContext)
}
