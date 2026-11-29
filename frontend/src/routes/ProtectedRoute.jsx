import React from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { usePermission } from '../hooks/usePermission';
import LoadingSpinner from '../components/common/LoadingSpinner';

const ProtectedRoute = ({ module = null, action = 'view', superAdminOnly = false }) => {
  const { isAuthenticated, loading, isSuperAdmin, user } = useAuth();
  const { can } = usePermission();

  if (loading) {
    return <LoadingSpinner text="VERIFYING ACCESS" subtext="Checking route permissions..." />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (superAdminOnly) {
    const isStrictSuperAdmin = Boolean(user?.roleId?.key === 'super_admin');
    if (!isStrictSuperAdmin) {
      return <Navigate to="/403" replace />;
    }
  }

  if (module) {
    const hasRight = isSuperAdmin || can(module, action);
    if (!hasRight) {
      return <Navigate to="/403" replace />;
    }
  }

  return <Outlet />;
};

export default ProtectedRoute;