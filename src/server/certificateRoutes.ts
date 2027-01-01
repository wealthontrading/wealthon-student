import { Router, type Request, type Response } from 'express';
import { sendPushToAllAdmins, sendPushToUser } from './push.js';
import {
  buildStudentCertificateOverview,
  deleteCertificateAdmin,
  grantEarlyCertificateAdmin,
  listCertificatesAdmin,
  reviewCertificateAdmin,
  submitStudentCertificateRequest,
  verifyCertificateByCodePublic,
} from './certificates.js';

interface BaseSessionInfo {
  userType: 'student' | 'admin';
  userId: number;
  viaCookie: boolean;
}

interface RouterDeps {
  lookupSession: (req: Request) => BaseSessionInfo | null;
  isValidCookieCsrf: (req: Request) => boolean;
}

export function createCertificateRouter({ lookupSession, isValidCookieCsrf }: RouterDeps): Router {
  const router = Router();

  function requireStudent(req: Request, res: Response): BaseSessionInfo | null {
    const sess = lookupSession(req);
    if (!sess || sess.userType !== 'student') {
      res.status(401).json({ error: 'Student sign-in required.' });
      return null;
    }
    if (req.method !== 'GET' && sess.viaCookie && !isValidCookieCsrf(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return null;
    }
    return sess;
  }

  function requireAdmin(req: Request, res: Response): BaseSessionInfo | null {
    const sess = lookupSession(req);
    if (!sess || sess.userType !== 'admin') {
      res.status(401).json({ error: 'Admin sign-in required.' });
      return null;
    }
    if (req.method !== 'GET' && sess.viaCookie && !isValidCookieCsrf(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return null;
    }
    return sess;
  }

  // Public: verify an approved certificate by its unique Certificate ID (QR code target)
  router.get('/api/public/verify-certificate/:code', (req: Request, res: Response) => {
    const rawCode = typeof req.params.code === 'string' ? req.params.code : '';
    const record = verifyCertificateByCodePublic(rawCode);
    if (!record) {
      res.status(404).json({
        valid: false,
        error: 'No approved WealthOn Trading Academy certificate matches this ID.',
      });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json(record);
  });

  // Student: fetch certificate eligibility, auto-filled details, and current status
  router.get('/api/student/certificate', (req: Request, res: Response) => {
    const sess = requireStudent(req, res);
    if (!sess) return;
    const overview = buildStudentCertificateOverview(sess.userId);
    if (!overview) {
      res.status(404).json({ error: 'Student account not found.' });
      return;
    }
    res.json(overview);
  });

  // Student: submit certificate request for admin verification (enforces >= 95% server-side)
  router.post('/api/student/certificate/submit', (req: Request, res: Response) => {
    const sess = requireStudent(req, res);
    if (!sess) return;
    const result = submitStudentCertificateRequest(sess.userId, {
      recipientName: req.body?.recipientName,
      courseName: req.body?.courseName,
      joinDate: req.body?.joinDate,
      completionDate: req.body?.completionDate,
      studentNote: req.body?.studentNote,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    void sendPushToAllAdmins({
      title: 'Certificate Request Submitted',
      body: `${result.certificate.recipientName} submitted a certificate request for verification.`,
      tag: `cert-req-${result.certificate.id}`,
      tab: 'certificates',
      url: '/?openTab=certificates',
    }).catch(() => {});
    res.json({
      ...result.overview,
      message: 'Certificate request submitted! Your admin will verify and approve it shortly.',
    });
  });

  // Admin: list all certificate requests and issued certificates
  router.get('/api/admin/certificates', (req: Request, res: Response) => {
    const sess = requireAdmin(req, res);
    if (!sess) return;
    const certificates = listCertificatesAdmin();
    res.json({ certificates });
  });

  // Admin: directly issue / grant an early certificate to any student (even < 95% progress)
  router.post('/api/admin/certificates/early-grant', (req: Request, res: Response) => {
    const sess = requireAdmin(req, res);
    if (!sess) return;
    const result = grantEarlyCertificateAdmin({
      studentId: req.body?.studentId,
      recipientName: req.body?.recipientName,
      courseName: req.body?.courseName,
      joinDate: req.body?.joinDate,
      completionDate: req.body?.completionDate,
      adminNote: req.body?.adminNote,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    void sendPushToUser('student', Number(result.certificate.studentId), {
      title: 'Your Certificate is Ready!',
      body: `Congratulations ${result.certificate.recipientName}! Your WealthOn Trading Academy certificate has been approved for download.`,
      tag: `cert-approved-${result.certificate.id}`,
      tab: 'certificate',
      url: '/?openTab=certificate',
    }).catch(() => {});
    res.json({
      certificate: result.certificate,
      certificates: result.certificates,
      message: `Certificate issued and unlocked for ${result.certificate.recipientName}.`,
    });
  });

  // Admin: approve or reject a submitted certificate request (with optional field edits)
  router.patch('/api/admin/certificates/:id/review', (req: Request, res: Response) => {
    const sess = requireAdmin(req, res);
    if (!sess) return;
    const certId = Number(req.params.id);
    const result = reviewCertificateAdmin(certId, {
      action: req.body?.action,
      recipientName: req.body?.recipientName,
      courseName: req.body?.courseName,
      joinDate: req.body?.joinDate,
      completionDate: req.body?.completionDate,
      adminNote: req.body?.adminNote,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    if (result.certificate.status === 'approved') {
      void sendPushToUser('student', Number(result.certificate.studentId), {
        title: 'Your Certificate is Approved!',
        body: `Congratulations ${result.certificate.recipientName}! Open Profile → Certificate to download it now.`,
        tag: `cert-approved-${result.certificate.id}`,
        tab: 'certificate',
        url: '/?openTab=certificate',
      }).catch(() => {});
    } else if (result.certificate.status === 'rejected') {
      void sendPushToUser('student', Number(result.certificate.studentId), {
        title: 'Certificate Request Needs Update',
        body: result.certificate.adminNote
          ? `Admin remark: ${result.certificate.adminNote}`
          : 'Please check your Profile → Certificate page to review and resubmit.',
        tag: `cert-rejected-${result.certificate.id}`,
        tab: 'certificate',
        url: '/?openTab=certificate',
      }).catch(() => {});
    }
    res.json({
      certificate: result.certificate,
      certificates: result.certificates,
      message:
        result.certificate.status === 'approved'
          ? `Certificate approved for ${result.certificate.recipientName}.`
          : `Certificate request returned to ${result.certificate.recipientName}.`,
    });
  });

  // Admin: revoke / delete a certificate record
  router.delete('/api/admin/certificates/:id', (req: Request, res: Response) => {
    const sess = requireAdmin(req, res);
    if (!sess) return;
    const certId = Number(req.params.id);
    const result = deleteCertificateAdmin(certId);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({
      certificates: result.certificates,
      message: 'Certificate removed.',
    });
  });

  return router;
}
