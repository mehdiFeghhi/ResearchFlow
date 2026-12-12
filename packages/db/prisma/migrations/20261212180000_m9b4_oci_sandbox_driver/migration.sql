-- M9-B.4: the OCI sandbox driver is a first-class runtime backend.
ALTER TYPE "AgentSandboxDriver" ADD VALUE IF NOT EXISTS 'OCI';
