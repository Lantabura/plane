# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

# Test fixture for lantabura/checks (never imported by Python).

def track_a(issue_activities):
    issue_activities.append(
        IssueActivity(
            issue_id=issue_id,
            verb="updated",
            field="name",   # a comment, with ) and "quotes"
            comment="updated the name",
        )
    )


def track_estimate(new_estimate):
    IssueActivity(
        verb="removed" if new_estimate is None else "updated",
        field="estimate_" + new_estimate.estimate.type,
        comment="x",
    )


def relation(requested_data):
    IssueActivity(
        verb="updated",
        field=requested_data.get("relation_type"),
        comment=f"added {requested_data.get('relation_type')} relation",
    )
    IssueActivity(
        verb="deleted",
        field=(
            "blocking"
            if requested_data.get("relation_type") == "blocked_by"
            else "other"
        ),
        comment="x",
    )


def created():
    IssueActivity.objects.create(issue_id=1, comment="created the issue", verb="created")


def intake(requested_data):
    IssueActivity(comment="x", field="intake", verb=requested_data.get("status"))


def weird():
    IssueActivity(comment="x", field=compute_field(1, 2), verb="updated")


def query_only():
    return IssueActivity.objects.filter(issue_id=1).first()
