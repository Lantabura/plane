# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

# Test fixture for lantabura/checks (never imported by Python).

import uuid
from django.db import models


class TimeAuditModel(models.Model):
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


class UserAuditModel(models.Model):
    created_by = models.ForeignKey(
        "db.User",
        on_delete=models.SET_NULL,
        null=True,
    )
    updated_by = models.ForeignKey("db.User", on_delete=models.SET_NULL, null=True)

    class Meta:
        abstract = True


class SoftDeleteModel(models.Model):
    deleted_at = models.DateTimeField(null=True, blank=True)
    objects = SoftDeletionManager()

    class Meta:
        abstract = True


class AuditModel(TimeAuditModel, UserAuditModel, SoftDeleteModel):
    class Meta:
        abstract = True


class BaseModel(AuditModel):
    id = models.UUIDField(default=uuid.uuid4, primary_key=True)

    class Meta:
        abstract = True


class ProjectBaseModel(BaseModel):
    project = models.ForeignKey("db.Project", on_delete=models.CASCADE)
    workspace = models.ForeignKey("db.Workspace", on_delete=models.CASCADE)

    class Meta:
        abstract = True


class State(ProjectBaseModel):
    name = models.CharField(max_length=255)
    group = models.CharField(max_length=20)
    tags = models.ManyToManyField("db.Tag")
    parent = models.ForeignKey("self", on_delete=models.CASCADE, db_column="parent_state_pk")

    class Meta:
        db_table = "states"


class Label(
    ProjectBaseModel,
):
    name = models.CharField(max_length=255)
    owner = models.OneToOneField("db.User", on_delete=models.CASCADE)

    def helper(self):
        not_a_field = models.CharField(max_length=1)
        return not_a_field


class Cycle(ProjectBaseModel):
    class Meta:
        db_table = "cycles"
