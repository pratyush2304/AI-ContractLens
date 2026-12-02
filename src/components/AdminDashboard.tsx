import { RefreshCw, Shield, Users } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { AdminOverview, BillingPlanId } from '../../shared/types';
import { adminUpdateUserCredits, fetchAdminOverview } from '../api/client';
import { SeverityBadge } from './SeverityBadge';

export function AdminDashboard() {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAdminOverview();
      setOverview(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load admin overview.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleGrantCredits = async (userId: string, nextCredits: number, planId?: BillingPlanId) => {
    setBusyUserId(userId);
    setError(null);
    try {
      await adminUpdateUserCredits({ userId, creditsRemaining: nextCredits, planId });
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update user.');
    } finally {
      setBusyUserId(null);
    }
  };

  return (
    <section aria-labelledby="admin-heading">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
        <div>
          <h2 id="admin-heading" style={{ margin: '0 0 0.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Shield size={20} color="var(--accent)" aria-hidden="true" />
            Admin Control Center
          </h2>
          <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: '0.92rem' }}>
            Monitor workspace activity, manage user credits/plans, and inspect high-risk contract trends.
          </p>
        </div>

        <button type="button" className="btn btn-sm" onClick={() => void loadOverview()} disabled={loading}>
          <RefreshCw size={15} aria-hidden="true" />
          Refresh Metrics
        </button>
      </div>

      {error && (
        <div className="alert-error" role="alert">
          <span>{error}</span>
        </div>
      )}

      {loading && !overview ? (
        <div className="card">
          <p style={{ margin: 0 }}>Loading administrator metrics…</p>
        </div>
      ) : (
        overview && (
          <>
            <div className="admin-stats-grid">
              <div className="card">
                <span className="stat-label">Registered Users</span>
                <p className="stat-value">{overview.stats.totalUsers}</p>
              </div>
              <div className="card">
                <span className="stat-label">Admin Accounts</span>
                <p className="stat-value">{overview.stats.adminUsers}</p>
              </div>
              <div className="card">
                <span className="stat-label">Contracts Analyzed</span>
                <p className="stat-value">{overview.stats.totalAnalyses}</p>
              </div>
              <div className="card">
                <span className="stat-label">High-Risk Flagged</span>
                <p className="stat-value" style={{ color: 'var(--high-ink)' }}>
                  {overview.stats.highRiskCount}
                </p>
              </div>
            </div>

            <div className="card" style={{ marginBottom: '1.25rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.85rem' }}>
                <Users size={18} aria-hidden="true" />
                <h3 style={{ margin: 0 }}>User Accounts &amp; Credits</h3>
              </div>

              <div tabIndex={0} role="region" aria-labelledby="admin-users-caption" className="table-wrapper">
                <table>
                  <caption id="admin-users-caption">Registered Users &amp; SaaS Plans</caption>
                  <thead>
                    <tr>
                      <th scope="col">Name</th>
                      <th scope="col">Email</th>
                      <th scope="col">Role</th>
                      <th scope="col">Plan</th>
                      <th scope="col">Credits</th>
                      <th scope="col">Admin Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.users.map((u) => (
                      <tr key={u.id}>
                        <th scope="row">{u.name}</th>
                        <td data-label="Email">{u.email}</td>
                        <td data-label="Role">
                          <span className="meta-chip">{u.role}</span>
                        </td>
                        <td data-label="Plan">{u.planId}</td>
                        <td data-label="Credits">
                          <strong>{u.planId === 'agency-monthly' ? 'Unlimited' : u.creditsRemaining}</strong>
                        </td>
                        <td data-label="Admin Actions">
                          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="btn btn-sm"
                              disabled={busyUserId === u.id}
                              onClick={() => handleGrantCredits(u.id, u.creditsRemaining + 5)}
                            >
                              +5 Credits
                            </button>
                            {u.planId !== 'agency-monthly' && (
                              <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                disabled={busyUserId === u.id}
                                onClick={() => handleGrantCredits(u.id, 999, 'agency-monthly')}
                              >
                                Grant Agency
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card">
              <h3 style={{ marginTop: 0 }}>Recent Audit Activity</h3>
              <div tabIndex={0} role="region" aria-labelledby="admin-audit-caption" className="table-wrapper">
                <table>
                  <caption id="admin-audit-caption">Recent Sign-Ins &amp; Contract Reviews</caption>
                  <thead>
                    <tr>
                      <th scope="col">Time</th>
                      <th scope="col">User</th>
                      <th scope="col">Action</th>
                      <th scope="col">Detail</th>
                      <th scope="col">Risk</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.recentActivity.length === 0 ? (
                      <tr>
                        <td colSpan={5}>No recorded activity in this session yet.</td>
                      </tr>
                    ) : (
                      overview.recentActivity.map((entry) => (
                        <tr key={entry.id}>
                          <th scope="row">{new Date(entry.timestamp).toLocaleTimeString()}</th>
                          <td data-label="User">
                            {entry.userEmail} ({entry.userRole})
                          </td>
                          <td data-label="Action">
                            <code>{entry.action}</code>
                          </td>
                          <td data-label="Detail">{entry.detail}</td>
                          <td data-label="Risk">
                            {entry.riskLevel ? (
                              <SeverityBadge
                                severity={
                                  entry.riskLevel === 'High'
                                    ? 'high'
                                    : entry.riskLevel === 'Moderate'
                                    ? 'medium'
                                    : 'low'
                                }
                              />
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )
      )}
    </section>
  );
}
