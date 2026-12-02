#!/usr/bin/env bash
# One-time setup of a fresh Ubuntu 24.04 VPS. Run as root:
#   curl -fsSL <raw url>/deploy/bootstrap-vps.sh | bash -s -- "<deploy ssh public key>"
set -euo pipefail
PUBKEY="${1:?pass the SSH public key of the deploy user}"

apt-get update
apt-get -y upgrade
apt-get install -y ca-certificates curl ufw fail2ban unattended-upgrades rclone

# Docker Engine + compose plugin (official repo)
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
  > /etc/apt/sources.list.d/docker.list
apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

# Deploy user: owns /opt/nazva, can run docker, SSH key only
id deploy >/dev/null 2>&1 || adduser --disabled-password --gecos "" deploy
usermod -aG docker deploy
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
echo "$PUBKEY" >> /home/deploy/.ssh/authorized_keys
chown deploy:deploy /home/deploy/.ssh/authorized_keys && chmod 600 /home/deploy/.ssh/authorized_keys
install -d -o deploy -g deploy /opt/nazva /opt/nazva/backups

# SSH: keys only, no root login
sed -i 's/^#\?PasswordAuthentication .*/PasswordAuthentication no/; s/^#\?PermitRootLogin .*/PermitRootLogin no/' /etc/ssh/sshd_config
systemctl reload ssh

# Firewall: SSH + HTTP/HTTPS (+ HTTP/3)
ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

dpkg-reconfigure -f noninteractive unattended-upgrades
timedatectl set-timezone Europe/Kyiv

# Nightly backup at 03:15 Kyiv time
echo "15 3 * * * deploy /opt/nazva/backup.sh >> /opt/nazva/backups/backup.log 2>&1" > /etc/cron.d/nazva-backup

echo "Done. Next: see deploy/README.md, step 'First deploy'."
