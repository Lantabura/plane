# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

# lantabura: seed for the LOCAL test stack. Runs inside the backend image (`manage.py shell`).
# Users, instance and workspace are written with the ORM (creating a workspace through the API
# would also queue Plane's demo data). Everything inside the project goes through the app API, so
# activities and notifications are produced by the worker exactly as in real use.

import os
from datetime import date, timedelta
from uuid import uuid4

from django.core.cache import cache
from rest_framework.test import APIClient

from plane.db.models import Issue, Profile, Project, User, Workspace, WorkspaceMember
from plane.license.models import Instance, InstanceAdmin

PASSWORD = "LocalOnly-123!"
SLUG = "lantabura-local"
ADMIN, MEMBER = 20, 15

if not os.environ.get("SECRET_KEY", "").startswith("local-only-"):
    raise SystemExit("Refusing to seed: this is not the local test stack.")


def make_user(letter):
    email = f"{letter.lower()}@example.com"
    user = User.objects.filter(email=email).first()
    if not user:
        user = User(email=email, username=f"local-{letter.lower()}", first_name=f"User {letter}", display_name=letter)
        user.set_password(PASSWORD)
        user.is_password_autoset = False
        user.is_email_verified = True
        user.save()
    profile, _ = Profile.objects.get_or_create(user=user)
    profile.is_onboarded = True
    profile.is_tour_completed = True
    profile.is_navigation_tour_completed = True
    profile.onboarding_step = {key: True for key in profile.onboarding_step}
    profile.save()
    return user


def call(client, method, path, data=None):
    response = getattr(client, method)(path, data, format="json")
    if response.status_code >= 300:
        raise SystemExit(f"{method.upper()} {path} -> {response.status_code}: {response.content[:500]!r}")
    return response.json() if response.content else None


a, b, c = (make_user(letter) for letter in "ABC")

instance = Instance.objects.first()
if instance is None:
    raise SystemExit("No instance record yet: is the api container healthy?")
instance.is_setup_done = True
instance.is_signup_screen_visited = True
instance.save()
# The api healthcheck has already cached "setup not done" for two hours.
cache.delete("/api/instances/")
InstanceAdmin.objects.get_or_create(instance=instance, user=a, defaults={"role": ADMIN, "is_verified": True})

workspace = Workspace.objects.filter(slug=SLUG).first()
if not workspace:
    workspace = Workspace.objects.create(name="Lantabura Local", slug=SLUG, owner=a, organization_size="2-10")
for user, role in ((a, ADMIN), (b, MEMBER), (c, MEMBER)):
    WorkspaceMember.objects.get_or_create(workspace=workspace, member=user, defaults={"role": role})
    Profile.objects.filter(user=user).update(last_workspace_id=workspace.id)

if Project.objects.filter(workspace=workspace, identifier="RT").exists():
    print("Seed already present, nothing to do.")
else:
    client = APIClient()
    client.force_authenticate(user=a)
    base = f"/api/workspaces/{SLUG}"

    project = call(
        client,
        "post",
        f"{base}/projects/",
        {"name": "Realtime Test", "identifier": "RT", "cycle_view": True, "module_view": True},
    )
    project_url = f"{base}/projects/{project['id']}"
    call(
        client,
        "post",
        f"{project_url}/members/",
        {"members": [{"member_id": str(u.id), "role": MEMBER} for u in (b, c)]},
    )

    call(client, "post", f"{project_url}/states/", {"name": "In Review", "color": "#8B5CF6", "group": "started"})
    states = call(client, "get", f"{project_url}/states/")
    labels = [
        call(client, "post", f"{project_url}/issue-labels/", {"name": name, "color": color})
        for name, color in (("bug", "#EF4444"), ("feature", "#22C55E"), ("design", "#3B82F6"), ("chore", "#6B7280"))
    ]

    today = date.today()
    priorities = ["urgent", "high", "medium", "low", "none"]
    assignees = [[a], [b], [c], [a, b], []]
    issue_ids = []
    for n in range(1, 41):
        issue = call(
            client,
            "post",
            f"{project_url}/issues/",
            {
                "name": f"Test work item {n:02d}",
                # As the editor stores it: otherwise the first viewer saves it back, which looks like their edit.
                "description_html": f'<p class="editor-paragraph-block" data-id="{uuid4()}">'
                f"Seeded description for work item {n:02d}.</p>",
                "state_id": states[n % len(states)]["id"],
                "priority": priorities[n % len(priorities)],
                "assignee_ids": [str(u.id) for u in assignees[n % len(assignees)]],
                "label_ids": [labels[n % len(labels)]["id"]],
                "start_date": str(today - timedelta(days=n % 7)),
                "target_date": str(today + timedelta(days=n % 10)),
            },
        )
        issue_ids.append(issue["id"])

    cycle = call(
        client,
        "post",
        f"{project_url}/cycles/",
        {
            "name": "Cycle 1",
            "project_id": project["id"],
            "start_date": str(today - timedelta(days=3)),
            "end_date": str(today + timedelta(days=11)),
        },
    )
    call(client, "post", f"{project_url}/cycles/{cycle['id']}/cycle-issues/", {"issues": issue_ids[:15]})
    module = call(client, "post", f"{project_url}/modules/", {"name": "Module 1"})
    call(client, "post", f"{project_url}/modules/{module['id']}/issues/", {"issues": issue_ids[10:22]})

    print(f"Seeded {Issue.issue_objects.filter(project_id=project['id']).count()} work items.")

print(f"Log in with a@example.com, b@example.com or c@example.com, password {PASSWORD}")
